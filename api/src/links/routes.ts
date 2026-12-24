import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { ObjectId } from "mongodb";
import type { DrivesRepository } from "../drives/repository.js";
import { BadZipCursorError, zipManifestPage } from "../files/zip.js";
import { deliveryFor } from "../files/disposition.js";
import { URL_TTL_SECONDS, type FileStore } from "../files/store.js";
import type { ItemDoc, ItemsRepository } from "../items/repository.js";
import { decodeCursor, encodeCursor } from "../items/sort.js";
import type { Limit, RateLimiter } from "../limits/rate-limit.js";
import { isLive, type LinksRepository } from "./repository.js";

export interface PublicDeps {
  links: LinksRepository;
  items: ItemsRepository;
  drives: DrivesRepository;
  files?: FileStore;
  limiter: RateLimiter;
  limits?: Partial<PublicLimits>;
}

export interface PublicLimits {
  /** Every public request, per IP. */
  requests: Limit;
  /** Unknown, expired or revoked tokens, per IP: guessing is cut off quickly. */
  misses: Limit;
}

export const DEFAULT_LIMITS: PublicLimits = {
  requests: { max: 300, windowSeconds: 300 },
  misses: { max: 20, windowSeconds: 600 },
};

const PAGE_SIZE = 100;
const SORT = { field: "name", dir: 1 } as const;

type Req = FastifyRequest<{ Params: { token: string; itemId?: string }; Querystring: { folderId?: string; after?: string; inline?: string } }>;

/** The caller's address: API Gateway's view of it on Lambda (headers can be forged), else the socket's. */
function clientIp(request: FastifyRequest): string {
  const lambda = (request as { awsLambda?: { event?: { requestContext?: { http?: { sourceIp?: string } } } } }).awsLambda;
  return lambda?.event?.requestContext?.http?.sourceIp ?? request.ip;
}

const publicItem = (i: ItemDoc) => ({
  id: i._id.toHexString(),
  kind: i.kind === "folder" ? "FOLDER" : "FILE",
  name: i.name,
  size: i.size ?? null,
  ext: i.ext ?? null,
  category: i.category ?? null,
  mimeType: i.mimeType ?? null,
  modifiedAt: i.modifiedAt.toISOString(),
});

class Unavailable extends Error {}
class NotInLink extends Error {}

/**
 * Public links, without signing in (R34): GET /public/:token for what the link is, /list for a
 * folder in it, /url/:itemId for a file's presigned URL and /download/:itemId to be sent there. Each
 * request checks the link is live, the item is the linked one or inside it, and nothing is in
 * the trash. Answers are never cached and every caller is rate-limited by IP (N3).
 */
export function registerPublicRoutes(app: FastifyInstance, deps: PublicDeps): void {
  const limits = { ...DEFAULT_LIMITS, ...deps.limits };

  async function resolve(token: string) {
    const link = await deps.links.findByToken(token);
    if (!link || !isLive(link)) throw new Unavailable();
    const [root, drive] = await Promise.all([deps.items.findById(link.itemId), deps.drives.findById(link.driveId)]);
    if (!root || root.trashed || root.uploadStatus === "uploading" || !drive || drive.deletedAt) throw new Unavailable();
    return { link, root };
  }

  /** An item in the link: the linked item itself or something inside it, not trashed. */
  async function within(root: ItemDoc, id: string | undefined): Promise<ItemDoc> {
    if (!id || id === root._id.toHexString()) return root;
    const item = ObjectId.isValid(id) ? await deps.items.findById(id) : null;
    if (!item || item.trashed || item.uploadStatus === "uploading" || !item.ancestors.some((a) => a._id.equals(root._id))) throw new NotInLink();
    return item;
  }

  async function guard(request: Req, reply: FastifyReply, handle: (root: ItemDoc, expiresAt: Date) => Promise<unknown>) {
    reply.header("cache-control", "no-store").header("referrer-policy", "no-referrer").header("x-robots-tag", "noindex");
    const ip = clientIp(request);
    const wait = (await deps.limiter.blocked(`pubmiss:${ip}`, limits.misses)) ?? (await deps.limiter.hit(`pub:${ip}`, limits.requests));
    if (wait) return reply.code(429).header("retry-after", String(wait)).send({ error: "rate_limited", retryAfter: wait });
    try {
      const { link, root } = await resolve(request.params.token);
      return await handle(root, link.expiresAt);
    } catch (err) {
      if (err instanceof Unavailable) {
        await deps.limiter.hit(`pubmiss:${ip}`, limits.misses);
        return reply.code(404).send({ error: "unavailable" });
      }
      if (err instanceof NotInLink) return reply.code(404).send({ error: "not_found" });
      throw err;
    }
  }

  async function signed(root: ItemDoc, itemId: string | undefined, inline: boolean) {
    const item = await within(root, itemId);
    if (item.kind !== "file" || !item.s3Key) throw new NotInLink();
    if (!deps.files) throw new Error("file storage not configured");
    const delivery = deliveryFor(item.name, item.mimeType, inline);
    const url = await deps.files.presignGet(item.s3Key, delivery);
    return { url, expiresAt: new Date(Date.now() + URL_TTL_SECONDS * 1000).toISOString(), inline: delivery.inline, contentType: delivery.contentType };
  }

  app.get("/public/:token", (request: Req, reply) =>
    guard(request, reply, async (root, expiresAt) => ({ item: publicItem(root), expiresAt: expiresAt.toISOString() })),
  );

  app.get("/public/:token/list", (request: Req, reply) =>
    guard(request, reply, async (root) => {
      const folder = await within(root, request.query.folderId);
      if (folder.kind !== "folder") throw new NotInLink();
      let cursor;
      try {
        cursor = request.query.after ? decodeCursor(request.query.after, SORT) : undefined;
      } catch {
        return reply.code(400).send({ error: "bad_cursor" });
      }
      const page = await deps.items.listFolder({ driveId: folder.driveId, parentId: folder._id, sort: SORT, cursor, limit: PAGE_SIZE });
      // The path from the linked folder down, never above it.
      const from = folder.ancestors.findIndex((a) => a._id.equals(root._id));
      const path = from < 0 ? [] : folder.ancestors.slice(from).map((a) => ({ id: a._id.toHexString(), name: a.name }));
      return { folder: publicItem(folder), path, items: page.items.map(publicItem), nextCursor: page.next ? encodeCursor(page.next) : null };
    }),
  );

  app.get("/public/:token/zipManifest", (request: Req, reply) =>
    guard(request, reply, async (root, expiresAt) => {
      const folder = await within(root, request.query.folderId);
      if (folder.kind !== "folder") throw new NotInLink();
      if (!deps.files) throw new Error("file storage not configured");
      try {
        // The file links stop working when the share link does.
        const ttlSeconds = Math.floor((expiresAt.getTime() - Date.now()) / 1000);
        const page = await zipManifestPage(deps.items, deps.files, folder, request.query.after, { ttlSeconds });
        return { ...page, entries: page.entries.map((e) => ({ ...e, modifiedAt: e.modifiedAt.toISOString() })) };
      } catch (err) {
        if (err instanceof BadZipCursorError) return reply.code(400).send({ error: "bad_cursor" });
        throw err;
      }
    }),
  );

  app.get("/public/:token/url/:itemId", (request: Req, reply) =>
    guard(request, reply, (root) => signed(root, request.params.itemId, request.query.inline === "1" || request.query.inline === "true")),
  );

  app.get("/public/:token/download/:itemId", (request: Req, reply) =>
    guard(request, reply, async (root) => reply.redirect((await signed(root, request.params.itemId, false)).url, 302)),
  );
}

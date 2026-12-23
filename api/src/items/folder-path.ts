import type { MercuriusContext } from "mercurius";
import type { DriveDoc } from "../drives/repository.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { cleanItemName } from "../graphql/validate.js";
import { FileInTheWayError, MAX_DEPTH, type ItemDoc } from "./repository.js";

/** Folders in one relative path. */
export const MAX_FOLDERS_IN_PATH = 50;

/**
 * Walks a relative folder path ("Trip/Day 1") under parent, creating the folders that don't exist
 * yet, and returns the deepest one (parent itself for an empty path). The caller checks access.
 * Used by folder uploads, for the folders that hold files and for empty ones.
 */
export async function ensureFolderPath(
  ctx: MercuriusContext,
  drive: DriveDoc,
  parent: ItemDoc | null,
  relativePath: string | null | undefined,
): Promise<ItemDoc | null> {
  const segments = (relativePath ?? "").split("/").filter((p) => p !== "");
  if (segments.length > MAX_FOLDERS_IN_PATH) {
    throw gqlError("BAD_USER_INPUT", `A folder upload can be at most ${MAX_FOLDERS_IN_PATH} folders deep.`);
  }
  const names = segments.map((p) => cleanItemName(p, "Folder name"));
  if ((parent?.ancestors.length ?? -1) + 1 + names.length >= MAX_DEPTH) {
    throw gqlError("BAD_USER_INPUT", `Folders can be nested at most ${MAX_DEPTH} levels deep.`);
  }
  let at = parent;
  for (const name of names) {
    try {
      at = await repos(ctx).items.ensureFolder({
        driveId: drive._id,
        parent: at,
        name,
        userId: ctx.auth.userId,
        userName: ctx.auth.name ?? ctx.auth.email,
      });
    } catch (err) {
      if (err instanceof FileInTheWayError) {
        throw gqlError("CONFLICT", `A file named "${name}" is where the folder "${err.path}" would go. Rename it, then try again.`, {
          reason: "FILE_IN_THE_WAY",
        });
      }
      throw err;
    }
  }
  return at;
}

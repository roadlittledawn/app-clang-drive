import { GraphQLScalarType, Kind } from "graphql";
import type { MercuriusContext } from "mercurius";
import type { AuthContext } from "./auth/context.js";
import { driveResolvers, driveSchema } from "./drives/resolvers.js";
import { repos, type Repos } from "./graphql/context.js";
import { fileResolvers, fileSchema } from "./files/resolvers.js";
import type { FileStore } from "./files/store.js";
import type { ProcessingQueue } from "./processor/queue.js";
import { organizeResolvers, organizeSchema } from "./items/organize.js";
import { itemResolvers, itemSchema } from "./items/resolvers.js";
import { searchResolvers, searchSchema } from "./search/resolvers.js";
import { linkResolvers, linkSchema } from "./links/resolvers.js";
import { shareResolvers, shareSchema } from "./shares/resolvers.js";
import { gqlError } from "./graphql/errors.js";
import { trashResolvers, trashSchema } from "./trash/resolvers.js";
import { homeResolvers, homeSchema } from "./home/resolvers.js";
import { processingResolvers, processingSchema } from "./processor/resolvers.js";
import { privacyResolvers, privacySchema } from "./items/privacy.js";

// The GraphQL schema: base types here, one module per area (SDL + resolvers) merged below.
const baseSchema = /* GraphQL */ `
  scalar DateTime

  type Query {
    "Liveness check for the walking skeleton."
    hello: String!
    "The signed-in user."
    me: User!
    "People who use Clang Drive, matching name or email (for sharing and membership pickers, R3)."
    users(q: String): [Person!]!
  }

  type Mutation

  type User {
    id: ID!
    email: String!
    name: String
    "Roles in Clang Drive, e.g. admin."
    roles: [String!]!
    isAdmin: Boolean!
  }
`;

export const schema = [baseSchema, driveSchema, itemSchema, organizeSchema, fileSchema, searchSchema, shareSchema, linkSchema, trashSchema, homeSchema, processingSchema, privacySchema].join("\n");

export type { Repos };

declare module "mercurius" {
  interface MercuriusContext {
    auth: AuthContext;
    /** Undefined when the API runs without a database (some tests, local dev without Mongo). */
    repos?: Repos;
    /** Undefined when no files bucket is configured. */
    files?: FileStore;
    /** Undefined when no processing queue is configured (local dev, most tests). */
    queue?: ProcessingQueue;
    log?: { warn: (obj: object, msg: string) => void };
  }
}

const DateTime = new GraphQLScalarType<Date, string>({
  name: "DateTime",
  description: "An ISO 8601 timestamp, e.g. 2026-12-22T17:14:51.853Z.",
  serialize: (value) => (value as Date).toISOString(),
  parseValue: (value) => {
    const d = new Date(value as string);
    if (typeof value !== "string" || Number.isNaN(d.getTime())) throw gqlError("BAD_USER_INPUT", "Invalid DateTime");
    return d;
  },
  parseLiteral: (ast) => {
    const d = ast.kind === Kind.STRING ? new Date(ast.value) : new Date(Number.NaN);
    if (Number.isNaN(d.getTime())) throw gqlError("BAD_USER_INPUT", "Invalid DateTime");
    return d;
  },
});

export const resolvers = {
  DateTime,
  Query: {
    hello: () => "Hello from Clang Drive",
    me: (_root: unknown, _args: unknown, ctx: MercuriusContext) => ({
      id: ctx.auth.userId,
      email: ctx.auth.email,
      name: ctx.auth.name,
      roles: ctx.auth.roles,
      isAdmin: ctx.auth.isAdmin,
    }),
    users: async (_root: unknown, args: { q?: string | null }, ctx: MercuriusContext) => {
      const people = await repos(ctx).users.search(args.q ?? undefined);
      return people.map((p) => ({ id: p._id, email: p.email, name: p.name }));
    },
    ...driveResolvers.Query,
    ...itemResolvers.Query,
    ...searchResolvers.Query,
    ...organizeResolvers.Query,
    ...fileResolvers.Query,
    ...shareResolvers.Query,
    ...trashResolvers.Query,
    ...homeResolvers.Query,
  },
  Mutation: {
    ...driveResolvers.Mutation,
    ...itemResolvers.Mutation,
    ...organizeResolvers.Mutation,
    ...shareResolvers.Mutation,
    ...linkResolvers.Mutation,
    ...fileResolvers.Mutation,
    ...trashResolvers.Mutation,
    ...processingResolvers.Mutation,
    ...privacyResolvers.Mutation,
  },
  Drive: driveResolvers.Drive,
  Item: { ...itemResolvers.Item, ...organizeResolvers.Item, ...shareResolvers.Item, ...linkResolvers.Item, ...trashResolvers.Item, ...processingResolvers.Item, ...privacyResolvers.Item },
  TrashPage: trashResolvers.TrashPage,
  StorageSummary: homeResolvers.StorageSummary,
  Link: linkResolvers.Link,
  Share: shareResolvers.Share,
  SharedEntry: shareResolvers.SharedEntry,
  FolderPage: itemResolvers.FolderPage,
  AppliedSearch: searchResolvers.AppliedSearch,
};

import { GraphQLScalarType, Kind } from "graphql";
import type { MercuriusContext } from "mercurius";
import { driveRole, type Role } from "./access/roles.js";
import type { AuthContext } from "./auth/context.js";
import type { DriveDoc, DrivesRepository } from "./drives/repository.js";
import { gqlError } from "./graphql/errors.js";

// GraphQL schema (SDL) and resolvers. One resolver module per area as the API grows.
export const schema = /* GraphQL */ `
  scalar DateTime

  type Query {
    "Liveness check for the walking skeleton."
    hello: String!
    "The signed-in user."
    me: User!
    "Your personal drive first, then the shared drives you're a member of, by name."
    drives: [Drive!]!
    "A drive you're a member of (or own). Null when it doesn't exist or you have no access."
    drive(id: ID!): Drive
  }

  type User {
    id: ID!
    email: String!
    name: String
    "Roles in Clang Drive, e.g. admin."
    roles: [String!]!
    isAdmin: Boolean!
  }

  enum DriveKind {
    PERSONAL
    SHARED
  }

  enum Role {
    OWNER
    MANAGER
    EDITOR
    VIEWER
  }

  type Drive {
    id: ID!
    kind: DriveKind!
    name: String!
    "Your role on this drive."
    myRole: Role!
    "Bytes of all files in the drive, trash included."
    bytesUsed: Float!
    createdAt: DateTime!
  }
`;

export interface Repos {
  drives: DrivesRepository;
}

declare module "mercurius" {
  interface MercuriusContext {
    auth: AuthContext;
    /** Undefined when the API runs without a database (some tests, local dev without Mongo). */
    repos?: Repos;
  }
}

function repos(ctx: MercuriusContext): Repos {
  if (!ctx.repos) throw new Error("database not configured");
  return ctx.repos;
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

type DriveParent = DriveDoc & { myRole: Role };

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
    drives: async (_root: unknown, _args: unknown, ctx: MercuriusContext): Promise<DriveParent[]> => {
      const { drives } = repos(ctx);
      await drives.ensurePersonal(ctx.auth.userId);
      const list = await drives.listForUser(ctx.auth.userId);
      return list.map((d) => ({ ...d, myRole: driveRole(ctx.auth.userId, d) }));
    },
    drive: async (_root: unknown, args: { id: string }, ctx: MercuriusContext): Promise<DriveParent | null> => {
      const { drives } = repos(ctx);
      await drives.ensurePersonal(ctx.auth.userId);
      const drive = await drives.findById(args.id);
      if (!drive || drive.deletedAt) return null;
      const myRole = driveRole(ctx.auth.userId, drive);
      // Not found and no access look the same, so ids can't be probed.
      return myRole === "none" ? null : { ...drive, myRole };
    },
  },
  Drive: {
    id: (d: DriveParent) => d._id.toHexString(),
    kind: (d: DriveParent) => d.kind.toUpperCase(),
    myRole: (d: DriveParent) => d.myRole.toUpperCase(),
  },
};

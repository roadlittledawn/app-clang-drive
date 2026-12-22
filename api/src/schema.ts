import type { MercuriusContext } from "mercurius";
import type { AuthContext } from "./auth/context.js";

// GraphQL schema (SDL) and resolvers. One resolver module per area as the API grows.
export const schema = /* GraphQL */ `
  type Query {
    "Liveness check for the walking skeleton."
    hello: String!
    "The signed-in user."
    me: User!
  }

  type User {
    id: ID!
    email: String!
    name: String
    "Roles in Clang Drive, e.g. admin."
    roles: [String!]!
    isAdmin: Boolean!
  }
`;

declare module "mercurius" {
  interface MercuriusContext {
    auth: AuthContext;
  }
}

export const resolvers = {
  Query: {
    hello: () => "Hello from Clang Drive",
    me: (_root: unknown, _args: unknown, ctx: MercuriusContext) => ({
      id: ctx.auth.userId,
      email: ctx.auth.email,
      name: ctx.auth.name,
      roles: ctx.auth.roles,
      isAdmin: ctx.auth.isAdmin,
    }),
  },
};

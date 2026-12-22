// GraphQL schema (SDL) and resolvers. One resolver module per area as the API grows.
export const schema = /* GraphQL */ `
  type Query {
    "Liveness check for the walking skeleton."
    hello: String!
  }
`;

export const resolvers = {
  Query: {
    hello: () => "Hello from Clang Drive",
  },
};

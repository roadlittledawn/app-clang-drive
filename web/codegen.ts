import type { CodegenConfig } from "@graphql-codegen/cli";

// Generates typed documents for every graphql(`...`) call in src/ from the API's schema.
// Run `npm run codegen -w web` after changing a query or the API schema (CI checks it's current).
const config: CodegenConfig = {
  schema: "../api/schema.graphql",
  documents: ["src/**/*.{ts,tsx}", "!src/gql/**/*"],
  ignoreNoDocuments: true,
  generates: {
    "src/gql/": {
      preset: "client",
      config: {
        documentMode: "string",
        useTypeImports: true,
        enumsAsTypes: true,
        scalars: { DateTime: "string" },
      },
      presetConfig: { fragmentMasking: false },
    },
  },
};

export default config;

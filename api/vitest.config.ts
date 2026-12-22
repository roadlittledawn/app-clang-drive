import { createRequire } from "node:module";
import { defineConfig } from "vitest/config";

const require = createRequire(import.meta.url);

export default defineConfig({
  resolve: {
    alias: {
      // graphql ships ESM and CJS builds. Vite would give our imports the ESM one while Mercurius
      // require()s the CJS one, and graphql rejects types from "another module or realm". Point both
      // at the file Node itself resolves, as in production.
      graphql: require.resolve("graphql"),
    },
  },
  test: {
    include: ["src/**/*.test.ts"],
  },
});

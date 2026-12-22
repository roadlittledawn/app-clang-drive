// Bundles the api Lambda into dist/api/index.mjs (ESM, Node 24, arm64-agnostic JS).
import * as esbuild from "esbuild";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

const outdir = "dist/api";
rmSync("dist", { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

await esbuild.build({
  entryPoints: { index: "src/lambda.ts" },
  outdir,
  outExtension: { ".js": ".mjs" },
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  minify: true,
  sourcemap: "linked",
  // The AWS SDK v3 ships with the Lambda Node runtime.
  external: ["@aws-sdk/*"],
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  logLevel: "info",
});

writeFileSync(`${outdir}/package.json`, JSON.stringify({ type: "module" }));

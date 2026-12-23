// Bundles the Lambdas, each into its own folder (dist/<name>/index.mjs; ESM, Node 24, arm64-agnostic
// JS): the api, and the daily janitor.
import * as esbuild from "esbuild";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";

const lambdas = { api: "src/lambda.ts", janitor: "src/janitor/lambda.ts" };
rmSync("dist", { recursive: true, force: true });

for (const [name, entry] of Object.entries(lambdas)) {
  const outdir = `dist/${name}`;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    entryPoints: { index: entry },
    outdir,
    outExtension: { ".js": ".mjs" },
    bundle: true,
    platform: "node",
    target: "node24",
    format: "esm",
    minify: true,
    sourcemap: "linked",
    // The AWS SDK is bundled, not taken from the Lambda runtime: presigned uploads depend on SDK
    // behavior (no default checksums, see files/store.ts) that an older runtime copy would lack.
    banner: {
      js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
    },
    logLevel: "info",
  });

  writeFileSync(`${outdir}/package.json`, JSON.stringify({ type: "module" }));
}

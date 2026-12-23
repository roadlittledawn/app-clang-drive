// Bundles the Lambdas, each into its own folder (dist/<name>/index.mjs; ESM, Node 24): the api, the
// daily janitor and the processor. The processor's sharp is a native module, so it isn't bundled:
// its Linux arm64 build is installed next to the bundle instead.
import * as esbuild from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const lambdas = { api: "src/lambda.ts", janitor: "src/janitor/lambda.ts", processor: "src/processor/lambda.ts" };
const native = { processor: ["sharp"] };
rmSync("dist", { recursive: true, force: true });

for (const [name, entry] of Object.entries(lambdas)) {
  const outdir = `dist/${name}`;
  mkdirSync(outdir, { recursive: true });
  await esbuild.build({
    entryPoints: { index: entry },
    external: native[name] ?? [],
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

  const deps = Object.fromEntries((native[name] ?? []).map((pkg) => [pkg, installedVersion(pkg)]));
  writeFileSync(`${outdir}/package.json`, JSON.stringify({ type: "module", dependencies: deps }, null, 2));
  if (Object.keys(deps).length) {
    // The Lambda runs Linux on arm64 with glibc: install those binaries, whatever this machine is.
    execFileSync("npm", ["install", "--omit=dev", "--no-package-lock", "--no-audit", "--no-fund", "--os=linux", "--cpu=arm64", "--libc=glibc"], {
      cwd: outdir,
      stdio: "inherit",
    });
  }
}

/** The version of a package this workspace has installed, so the Lambda gets the one the tests ran. */
function installedVersion(pkg) {
  // Workspaces hoist dependencies to the repo root's node_modules.
  return JSON.parse(readFileSync(new URL(`../../node_modules/${pkg}/package.json`, import.meta.url), "utf8")).version;
}

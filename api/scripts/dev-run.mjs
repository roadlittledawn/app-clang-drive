// Runs a dev entry point and restarts it when its code changes: node scripts/dev-run.mjs src/dev.ts
// It's bundled first, like the Lambdas. Run straight from source with tsx, our imports get graphql's
// ESM build and Mercurius gets the CJS one, and graphql rejects types from a second copy of itself.
import * as esbuild from "esbuild";
import { spawn } from "node:child_process";
import { basename } from "node:path";

const entry = process.argv[2];
const outfile = `dist/dev/${basename(entry, ".ts")}.mjs`;
let child;

function restart() {
  const start = () => {
    child = spawn(process.execPath, ["--enable-source-maps", outfile], { stdio: "inherit" });
  };
  if (child && child.exitCode === null && child.signalCode === null) {
    child.once("exit", start);
    child.kill();
  } else start();
}

const ctx = await esbuild.context({
  entryPoints: [entry],
  outfile,
  bundle: true,
  platform: "node",
  target: "node24",
  format: "esm",
  sourcemap: "linked",
  external: ["sharp"],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "warning",
  plugins: [{ name: "restart", setup: (b) => b.onEnd((r) => void (r.errors.length || restart())) }],
});
await ctx.watch();

for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    child?.kill();
    process.exit(0);
  });

// Writes the GraphQL schema as SDL to api/schema.graphql, for clients' code generation (web codegen).
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { printSdl } from "../src/schema-sdl.js";

const out = fileURLToPath(new URL("../schema.graphql", import.meta.url));
writeFileSync(out, printSdl());
console.log(`wrote ${out}`);

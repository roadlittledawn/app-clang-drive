#!/usr/bin/env node
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { config as loadEnv } from "dotenv";
import { graphqlClient } from "./api.js";
import { loadConfig } from "./config.js";
import { registerTools, SERVER_INSTRUCTIONS } from "./tools.js";
import { PlanStore } from "./upload.js";

// mcp-server/.env, whatever the working directory (Claude Code starts this from the repo root).
// quiet: stdout carries the MCP protocol, so nothing else may print there; diagnostics go to stderr.
const here = nodePath.dirname(fileURLToPath(import.meta.url));
loadEnv({ path: nodePath.resolve(here, "../.env"), quiet: true });

const config = loadConfig();
if (!config.apiKey) {
  console.error(`clang-drive MCP: CLANG_AUTH_API_KEY is not set, so tool calls will fail. Create a key at ${config.authBaseUrl}/keys?app=drive.`);
}

const gql = graphqlClient(config);
// One store for the process, so a plan made on one call can be confirmed on the next.
const plans = new PlanStore();

// serveStdio picks the protocol era from the client's opening message and builds one server for
// the connection, so both 2025-era and current clients work.
serveStdio(() => {
  const server = new McpServer({ name: "clang-drive", version: "0.1.0" }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
  registerTools(server, gql, undefined, plans);
  return server;
});

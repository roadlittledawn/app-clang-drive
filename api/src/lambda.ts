import awsLambdaFastify from "@fastify/aws-lambda";
import { buildApp } from "./app.js";

// Built once per Lambda container and reused across invocations.
const app = await buildApp({ logger: true });
const proxy = awsLambdaFastify(app);
await app.ready();

export const handler = proxy;

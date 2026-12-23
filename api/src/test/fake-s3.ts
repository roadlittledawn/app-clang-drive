import type { S3Client } from "@aws-sdk/client-s3";

type Call = { name: string; input: Record<string, unknown> };

/** An S3 client that records what it's asked and can fail the nth DeleteObjects call. */
export function fakeS3(opts: { failDeleteCall?: number; reportErrors?: boolean } = {}) {
  const calls: Call[] = [];
  let deletes = 0;
  const s3 = {
    send: async (cmd: { constructor: { name: string }; input: Record<string, unknown> }) => {
      calls.push({ name: cmd.constructor.name, input: cmd.input });
      if (cmd.constructor.name === "DeleteObjectsCommand") {
        deletes++;
        if (deletes === opts.failDeleteCall) throw new Error("S3 is down");
        if (opts.reportErrors) return { Errors: [{ Key: "x", Code: "InternalError" }] };
      }
      return {};
    },
  };
  const deletedKeys = () =>
    calls.filter((c) => c.name === "DeleteObjectsCommand").flatMap((c) => (c.input.Delete as { Objects: { Key: string }[] }).Objects.map((o) => o.Key));
  return { s3: s3 as unknown as S3Client, calls, deletedKeys };
}

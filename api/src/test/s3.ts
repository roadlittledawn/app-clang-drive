import {
  AbortMultipartUploadCommand,
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteObjectsCommand,
  ListMultipartUploadsCommand,
  ListObjectsV2Command,
  type S3Client,
} from "@aws-sdk/client-s3";
import { createS3Client } from "../files/store.js";

/**
 * The AWS Emulator, when this run is pointed at it (see AGENTS.md, "S3 tests"). Only a loopback
 * endpoint counts, so these tests can never reach real AWS. CI must run them, so there a missing
 * emulator fails instead of skipping.
 */
function emulatorEndpoint(): string | undefined {
  const url = process.env.AWS_ENDPOINT_URL;
  if (url && ["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)) return url;
  if (process.env.CI) throw new Error("CI must run the S3 tests: start the AWS Emulator and set AWS_ENDPOINT_URL");
  return undefined;
}

export const hasEmulator = emulatorEndpoint() !== undefined;

let n = 0;

/**
 * An S3 client on the emulator and a new, empty bucket for this test. Call remove() afterwards: the
 * emulator keeps everything in memory, and a run's multipart tests store hundreds of MB.
 */
export async function testBucket(): Promise<{ s3: S3Client; bucket: string; remove: () => Promise<void> }> {
  const s3 = createS3Client({ region: process.env.AWS_REGION ?? "us-east-1", forcePathStyle: true });
  const bucket = `test-${process.pid}-${Date.now()}-${n++}`;
  await s3.send(new CreateBucketCommand({ Bucket: bucket }));
  return { s3, bucket, remove: () => removeBucket(s3, bucket) };
}

async function removeBucket(s3: S3Client, Bucket: string): Promise<void> {
  const uploads = await s3.send(new ListMultipartUploadsCommand({ Bucket }));
  for (const u of uploads.Uploads ?? []) await s3.send(new AbortMultipartUploadCommand({ Bucket, Key: u.Key, UploadId: u.UploadId }));
  for (;;) {
    const page = await s3.send(new ListObjectsV2Command({ Bucket }));
    const keys = (page.Contents ?? []).map((o) => ({ Key: o.Key! }));
    if (keys.length === 0) break;
    await s3.send(new DeleteObjectsCommand({ Bucket, Delete: { Objects: keys } }));
  }
  await s3.send(new DeleteBucketCommand({ Bucket }));
}

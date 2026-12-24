import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Presigned URLs live 15 minutes: well inside the Lambda role's credential lifetime (docs/architecture.md: "An upload"). */
export const URL_TTL_SECONDS = 15 * 60;

/**
 * The S3 client for presigning. Checksums only when an operation requires one: by default the SDK
 * signs the CRC32 of an *empty* body into presigned PUT and UploadPart URLs, and S3 then rejects
 * the browser's real bytes.
 */
export function createS3Client(opts: { region?: string; forcePathStyle?: boolean } = {}): S3Client {
  return new S3Client({ ...opts, requestChecksumCalculation: "WHEN_REQUIRED" });
}

const named = (err: unknown, ...names: string[]) => err instanceof Error && names.includes(err.name);

/**
 * File bytes in the private S3 bucket. Browsers only ever get presigned URLs scoped to one object
 * (N2); the API never proxies bytes.
 */
export class FileStore {
  constructor(
    private readonly s3: S3Client,
    readonly bucket: string,
  ) {}

  /** A PUT URL for exactly this object, content type and size (they're part of the signature). */
  presignPut(key: string, contentType: string, size: number): Promise<string> {
    return getSignedUrl(
      this.s3,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: size }),
      { expiresIn: URL_TTL_SECONDS },
    );
  }

  /** A GET URL for one object, telling S3 which content type and disposition to answer with. */
  presignGet(key: string, response: { contentType: string; contentDisposition: string }, expiresIn = URL_TTL_SECONDS): Promise<string> {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentType: response.contentType,
        ResponseContentDisposition: response.contentDisposition,
        // Shared caches never keep a copy of a private file.
        ResponseCacheControl: "private, max-age=900",
      }),
      { expiresIn },
    );
  }

  /**
   * A GET URL for a thumbnail that stays the same for 10 minutes, so the browser can cache the image
   * across listings: it's signed as of the start of the current 10-minute window and lasts 25
   * minutes, so it's always good for at least 15.
   */
  presignThumbnail(key: string, now = new Date()): Promise<string> {
    const window = 10 * 60 * 1000;
    const signingDate = new Date(Math.floor(now.getTime() / window) * window);
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseCacheControl: "private, max-age=600" }),
      { expiresIn: 25 * 60, signingDate },
    );
  }

  /** An object's bytes, or its first `maxBytes` (a ranged GET). */
  async getBytes(key: string, maxBytes?: number): Promise<Uint8Array> {
    const out = await this.s3.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ...(maxBytes ? { Range: `bytes=0-${maxBytes - 1}` } : {}) }),
    );
    if (!out.Body) throw new Error(`S3 returned no body for ${key}`);
    return out.Body.transformToByteArray();
  }

  /** Writes a derived object (text, thumbnails). */
  async put(key: string, body: Uint8Array | string, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }

  async createMultipart(key: string, contentType: string): Promise<string> {
    const out = await this.s3.send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }));
    if (!out.UploadId) throw new Error("S3 returned no UploadId");
    return out.UploadId;
  }

  presignPart(key: string, uploadId: string, partNumber: number): Promise<string> {
    return getSignedUrl(
      this.s3,
      new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber }),
      { expiresIn: URL_TTL_SECONDS },
    );
  }

  /** Assembles the parts. Resolves false when S3 rejects them (missing, wrong ETag, too small). */
  async completeMultipart(key: string, uploadId: string, parts: { partNumber: number; etag: string }[]): Promise<boolean> {
    try {
      await this.s3.send(
        new CompleteMultipartUploadCommand({
          Bucket: this.bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
        }),
      );
      return true;
    } catch (err) {
      if (named(err, "InvalidPart", "InvalidPartOrder", "EntityTooSmall", "NoSuchUpload")) return false;
      throw err;
    }
  }

  /** The stored object's size, or undefined when it doesn't exist. */
  async size(key: string): Promise<number | undefined> {
    try {
      const out = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return out.ContentLength;
    } catch (err) {
      if (named(err, "NotFound", "NoSuchKey")) return undefined;
      throw err;
    }
  }

  async abortMultipart(key: string, uploadId: string): Promise<void> {
    try {
      await this.s3.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }));
    } catch (err) {
      if (!named(err, "NoSuchUpload")) throw err;
    }
  }

  /** Deletes up to 1000 objects. Throws when S3 couldn't delete any of them (deleting a missing key is fine). */
  async deleteMany(keys: string[]): Promise<void> {
    if (!keys.length) return;
    if (keys.length > 1000) throw new Error("deleteMany takes at most 1000 keys");
    const out = await this.s3.send(
      new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }),
    );
    if (out.Errors?.length) {
      const first = out.Errors[0]!;
      throw new Error(`S3 couldn't delete ${out.Errors.length} of ${keys.length} objects (${first.Key}: ${first.Code})`);
    }
  }

  /** Deletes the current version. (The bucket is versioned; the old version expires after 7 days.) */
  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}

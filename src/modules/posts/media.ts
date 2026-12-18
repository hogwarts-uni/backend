export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export const PHOTO_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type PhotoContentType = (typeof PHOTO_CONTENT_TYPES)[number];

export interface StoredMedia {
  body: ReadableStream;
  contentType: string;
  size: number;
  etag?: string;
}

export interface MediaStore {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  head(key: string): Promise<boolean>;
  get(key: string): Promise<StoredMedia | null>;
}

export class R2MediaStore implements MediaStore {
  private readonly bucket: R2Bucket;

  constructor(bucket: R2Bucket) {
    this.bucket = bucket;
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    await this.bucket.put(key, bytes, {
      httpMetadata: { contentType },
    });
  }

  async head(key: string): Promise<boolean> {
    const object = await this.bucket.head(key);
    return object !== null;
  }

  async get(key: string): Promise<StoredMedia | null> {
    const object = await this.bucket.get(key);
    if (!object) {
      return null;
    }
    return {
      body: object.body,
      contentType:
        object.httpMetadata?.contentType ?? "application/octet-stream",
      size: object.size,
      etag: object.httpEtag,
    };
  }
}

export function normalizePhotoContentType(
  header: string | undefined,
): { contentType: PhotoContentType; extension: string } | null {
  if (!header) {
    return null;
  }
  const contentType = header.split(";")[0]?.trim().toLowerCase();
  switch (contentType) {
    case "image/jpeg":
      return { contentType: "image/jpeg", extension: "jpg" };
    case "image/png":
      return { contentType: "image/png", extension: "png" };
    case "image/webp":
      return { contentType: "image/webp", extension: "webp" };
    default:
      return null;
  }
}

export function matchesImageSignature(
  bytes: Uint8Array,
  contentType: PhotoContentType,
): boolean {
  switch (contentType) {
    case "image/jpeg":
      return (
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff
      );
    case "image/png":
      return (
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a
      );
    case "image/webp":
      return (
        bytes.length >= 12 &&
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
  }
}

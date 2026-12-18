import type { StoredBuildContent, StoredBuildObject } from "./types";

export interface BuildStore {
  list(prefix: string): Promise<StoredBuildObject[]>;
  delete(keys: string[]): Promise<void>;
  get(key: string): Promise<StoredBuildContent | null>;
}

export class R2BuildStore implements BuildStore {
  private readonly bucket: R2Bucket;

  constructor(bucket: R2Bucket) {
    this.bucket = bucket;
  }

  async list(prefix: string): Promise<StoredBuildObject[]> {
    const objects: StoredBuildObject[] = [];
    let cursor: string | undefined;

    do {
      const page = await this.bucket.list({ prefix, cursor, limit: 1000 });
      for (const object of page.objects) {
        objects.push({
          key: object.key,
          size: object.size,
          uploaded: object.uploaded,
        });
      }
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);

    return objects;
  }

  async delete(keys: string[]): Promise<void> {
    for (let index = 0; index < keys.length; index += 1000) {
      await this.bucket.delete(keys.slice(index, index + 1000));
    }
  }

  async get(key: string): Promise<StoredBuildContent | null> {
    const object = await this.bucket.get(key);
    if (!object) {
      return null;
    }
    return {
      body: object.body,
      contentType:
        object.httpMetadata?.contentType ??
        "application/vnd.android.package-archive",
      size: object.size,
      etag: object.httpEtag,
    };
  }
}

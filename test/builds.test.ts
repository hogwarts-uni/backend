import { Hono, type MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";

import { ApiError } from "../src/lib/api-error";
import { createBuildsRouter } from "../src/modules/builds/routes";
import { BuildService } from "../src/modules/builds/service";
import type { BuildStore } from "../src/modules/builds/store";
import type {
  StoredBuildContent,
  StoredBuildObject,
} from "../src/modules/builds/types";
import type { AppEnv } from "../src/server/auth";

type FakeObject = {
  bytes: Uint8Array;
  contentType: string;
  uploaded: Date;
  etag: string;
};

class FakeBuildStore implements BuildStore {
  readonly objects = new Map<string, FakeObject>();

  put(key: string, options: { uploaded: string; bytes?: Uint8Array }): void {
    const bytes = options.bytes ?? new Uint8Array([1, 2, 3, 4]);
    this.objects.set(key, {
      bytes: new Uint8Array(bytes),
      contentType: "application/vnd.android.package-archive",
      uploaded: new Date(options.uploaded),
      etag: `etag-${key}`,
    });
  }

  async list(prefix: string): Promise<StoredBuildObject[]> {
    return [...this.objects.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({
        key,
        size: value.bytes.byteLength,
        uploaded: value.uploaded,
      }));
  }

  async delete(keys: string[]): Promise<void> {
    for (const key of keys) {
      this.objects.delete(key);
    }
  }

  async get(key: string): Promise<StoredBuildContent | null> {
    const entry = this.objects.get(key);
    if (!entry) {
      return null;
    }
    const buffer = new ArrayBuffer(entry.bytes.byteLength);
    new Uint8Array(buffer).set(entry.bytes);
    return {
      body: new Response(buffer).body!,
      contentType: entry.contentType,
      size: entry.bytes.byteLength,
      etag: entry.etag,
    };
  }
}

function createHarness(options: { mediaCdnBaseUrl?: string } = {}) {
  const store = new FakeBuildStore();
  const service = new BuildService({
    store,
    mediaCdnBaseUrl: options.mediaCdnBaseUrl,
  });
  return { store, service };
}

function createTestApp(service: BuildService) {
  const app = new Hono<AppEnv>();
  app.onError((error, c) => {
    if (error instanceof ApiError) {
      return c.json({ error: error.message, code: error.code }, error.status);
    }
    console.error(error);
    return c.json(
      { error: "Internal server error", code: "internal-error" },
      500,
    );
  });
  const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
    c.set("user", {
      id: "user-1",
      email: "dev@asfaloth.app",
      createdAt: 1766000000,
    });
    await next();
  };
  app.route("/api/v1", createBuildsRouter(() => service, { requireAuth }));
  return app;
}

describe("build artifacts backend", () => {
  it("lists debug and release artifacts newest first with CDN download URLs", async () => {
    const { store, service } = createHarness({
      mediaCdnBaseUrl: "https://cdn-asfaloth.ebichu.cc/",
    });
    const debugOld =
      "builds/android/debug/asfaloth-android-debug-1.0.0-aaa.apk";
    const debugNew =
      "builds/android/debug/asfaloth-android-debug-1.0.0-bbb.apk";
    const releaseNew =
      "builds/android/release/asfaloth-android-release-1.0.0-ccc.apk";
    store.put(debugOld, { uploaded: "2026-12-18T06:00:00Z" });
    store.put(debugNew, { uploaded: "2026-12-18T07:00:00Z" });
    store.put(releaseNew, { uploaded: "2026-12-18T08:00:00Z" });
    store.put("photos/author-1/id-1.jpg", {
      uploaded: "2026-12-18T09:00:00Z",
    });

    const app = createTestApp(service);
    const response = await app.request("http://localhost/api/v1/builds");
    const payload = (await response.json()) as {
      debug: Array<Record<string, unknown>>;
      release: Array<Record<string, unknown>>;
    };

    expect(response.status).toBe(200);
    expect(payload.debug.map((item) => item.name)).toEqual([
      "asfaloth-android-debug-1.0.0-bbb.apk",
      "asfaloth-android-debug-1.0.0-aaa.apk",
    ]);
    expect(payload.debug[0]).toMatchObject({
      key: debugNew,
      sizeBytes: 4,
      createdAt: 1797577200,
      downloadUrl: `https://cdn-asfaloth.ebichu.cc/${debugNew}`,
    });
    expect(payload.release).toHaveLength(1);
    expect(payload.release[0]).toMatchObject({
      key: releaseNew,
      downloadUrl: `https://cdn-asfaloth.ebichu.cc/${releaseNew}`,
    });
  });

  it("falls back to the worker content endpoint when no CDN base URL is configured", async () => {
    const { store, service } = createHarness();
    const key = "builds/android/debug/asfaloth-android-debug-1.0.0-aaa.apk";
    store.put(key, { uploaded: "2026-12-18T06:00:00Z" });

    const app = createTestApp(service);
    const response = await app.request("http://localhost/api/v1/builds");
    const payload = (await response.json()) as {
      debug: Array<{ downloadUrl: string }>;
    };
    const url = new URL(payload.debug[0].downloadUrl);

    expect(url.origin).toBe("http://localhost");
    expect(url.pathname).toBe("/api/v1/builds/content");
    expect(url.searchParams.get("key")).toBe(key);
  });

  it("cleans up stale builds, keeping 1 debug and 2 release artifacts", async () => {
    const { store, service } = createHarness();
    const debugKeys = [
      "builds/android/debug/asfaloth-android-debug-1.0.0-aaa.apk",
      "builds/android/debug/asfaloth-android-debug-1.0.0-bbb.apk",
      "builds/android/debug/asfaloth-android-debug-1.0.0-ccc.apk",
    ];
    const releaseKeys = [
      "builds/android/release/asfaloth-android-release-1.0.0-aaa.apk",
      "builds/android/release/asfaloth-android-release-1.0.0-bbb.apk",
      "builds/android/release/asfaloth-android-release-1.0.0-ccc.apk",
      "builds/android/release/asfaloth-android-release-1.0.0-ddd.apk",
    ];
    debugKeys.forEach((key, index) =>
      store.put(key, { uploaded: `2026-12-18T0${index + 1}:00:00Z` }),
    );
    releaseKeys.forEach((key, index) =>
      store.put(key, { uploaded: `2026-12-18T0${index + 1}:30:00Z` }),
    );
    store.put("photos/author-1/id-1.jpg", {
      uploaded: "2026-12-18T09:00:00Z",
    });
    store.put("builds/android/other/keep-me.apk", {
      uploaded: "2026-12-18T09:00:00Z",
    });

    const app = createTestApp(service);
    const response = await app.request(
      "http://localhost/api/v1/builds/cleanup",
      { method: "POST" },
    );
    const payload = (await response.json()) as {
      deleted: string[];
      kept: { debug: string[]; release: string[] };
    };

    expect(response.status).toBe(200);
    expect(payload.kept).toEqual({
      debug: ["builds/android/debug/asfaloth-android-debug-1.0.0-ccc.apk"],
      release: [
        "builds/android/release/asfaloth-android-release-1.0.0-ddd.apk",
        "builds/android/release/asfaloth-android-release-1.0.0-ccc.apk",
      ],
    });
    expect(payload.deleted.sort()).toEqual(
      [
        debugKeys[0],
        debugKeys[1],
        releaseKeys[0],
        releaseKeys[1],
      ].sort(),
    );
    for (const key of payload.deleted) {
      expect(store.objects.has(key)).toBe(false);
    }
    expect(store.objects.has(payload.kept.debug[0])).toBe(true);
    expect(store.objects.has(payload.kept.release[0])).toBe(true);
    expect(store.objects.has(payload.kept.release[1])).toBe(true);
    expect(store.objects.has("photos/author-1/id-1.jpg")).toBe(true);
    expect(store.objects.has("builds/android/other/keep-me.apk")).toBe(true);
  });

  it("requires authentication for cleanup", async () => {
    const { service } = createHarness();
    const app = new Hono<AppEnv>();
    app.route("/api/v1", createBuildsRouter(() => service));

    const response = await app.request(
      "http://localhost/api/v1/builds/cleanup",
      { method: "POST" },
      {
        APP_ENV: "test",
        AUTH_DB: {} as D1Database,
        ASFALOTH_DB: {} as D1Database,
        ASFALOTH_R2: {} as R2Bucket,
      },
    );

    expect(response.status).toBe(401);
  });

  it("streams build content and validates keys", async () => {
    const { store, service } = createHarness();
    const key = "builds/android/release/asfaloth-android-release-1.0.0-aaa.apk";
    store.put(key, {
      uploaded: "2026-12-18T06:00:00Z",
      bytes: new Uint8Array([9, 8, 7]),
    });
    const app = createTestApp(service);

    const ok = await app.request(
      `http://localhost/api/v1/builds/content?key=${encodeURIComponent(key)}`,
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe(
      "application/vnd.android.package-archive",
    );
    expect(ok.headers.get("content-disposition")).toBe(
      'attachment; filename="asfaloth-android-release-1.0.0-aaa.apk"',
    );
    expect(Array.from(new Uint8Array(await ok.arrayBuffer()))).toEqual([
      9, 8, 7,
    ]);

    const missingKey = await app.request(
      "http://localhost/api/v1/builds/content",
    );
    expect(missingKey.status).toBe(400);

    const invalidKey = await app.request(
      "http://localhost/api/v1/builds/content?key=photos%2Fauthor-1%2Fid-1.jpg",
    );
    expect(invalidKey.status).toBe(400);
    expect(await invalidKey.json()).toMatchObject({ code: "invalid-build-key" });

    const notFound = await app.request(
      "http://localhost/api/v1/builds/content?key=builds%2Fandroid%2Fdebug%2Fmissing.apk",
    );
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toMatchObject({ code: "build-not-found" });
  });
});

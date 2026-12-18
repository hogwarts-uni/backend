import { Hono, type MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";

import { ApiError } from "../src/lib/api-error";
import { MAX_PHOTO_BYTES, type MediaStore, type StoredMedia } from "../src/modules/posts/media";
import type { PostsRepository } from "../src/modules/posts/repository";
import { createPostsRouter } from "../src/modules/posts/routes";
import { PostService } from "../src/modules/posts/service";
import type {
  Cursor,
  NewPhotoRow,
  NewPostRow,
  PhotoRow,
  PostLikes,
  PostListResponse,
  PostResponse,
  PostRow,
  PostWithLikesRow,
} from "../src/modules/posts/types";
import type {
  AuthorDirectory,
  AuthorDirectoryUser,
} from "../src/modules/users/auth-directory";
import type { AppEnv } from "../src/server/auth";

const testUser = {
  id: "author-1",
  email: "linyi@asfaloth.app",
  createdAt: 1766000000,
};
const otherUser = {
  id: "author-2",
  email: "demo@ebichu.cc",
  createdAt: 1766000000,
};

const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

class FakePostsRepository implements PostsRepository {
  readonly posts = new Map<string, PostRow>();
  readonly photos = new Map<string, PhotoRow[]>();
  readonly photoKeys = new Map<string, PhotoRow>();
  readonly likes = new Map<string, Set<string>>();
  readonly teammatesByViewer = new Map<string, Set<string>>();

  async createPost(post: NewPostRow, photos: NewPhotoRow[]): Promise<void> {
    for (const photo of photos) {
      if (this.photoKeys.has(photo.r2Key)) {
        throw new Error("UNIQUE constraint failed: post_photos.r2_key");
      }
    }
    this.posts.set(post.id, {
      id: post.id,
      author_id: post.authorId,
      meal_type: post.mealType,
      created_at: post.createdAt,
      updated_at: post.updatedAt,
    });
    const rows: PhotoRow[] = photos.map((photo) => ({
      id: photo.id,
      post_id: photo.postId,
      position: photo.position,
      r2_key: photo.r2Key,
      total_calories: photo.totalCalories,
      calories_source: photo.caloriesSource,
      llm_results_json: photo.llmResultsJson,
      created_at: photo.createdAt,
      updated_at: photo.updatedAt,
    }));
    this.photos.set(post.id, rows);
    for (const row of rows) {
      this.photoKeys.set(row.r2_key, row);
    }
  }

  async findPostById(id: string): Promise<PostRow | null> {
    return this.posts.get(id) ?? null;
  }

  async findPostWithLikes(
    id: string,
    viewerUserId: string,
  ): Promise<PostWithLikesRow | null> {
    const post = this.posts.get(id);
    if (!post) {
      return null;
    }
    const likeSet = this.likes.get(id) ?? new Set<string>();
    return {
      ...post,
      like_count: likeSet.size,
      liked_by_me: likeSet.has(viewerUserId) ? 1 : 0,
    };
  }

  async listPostsWithLikes(options: {
    viewerUserId: string;
    limit: number;
    cursor: Cursor | null;
    authorId?: string;
    teamOfUserId?: string;
    from?: number;
    to?: number;
  }): Promise<PostWithLikesRow[]> {
    const rows = [...this.posts.values()]
      .filter((post) => {
        if (options.authorId && post.author_id !== options.authorId) {
          return false;
        }
        if (options.teamOfUserId) {
          const teammates = this.teammatesByViewer.get(options.teamOfUserId);
          if (!teammates || !teammates.has(post.author_id)) {
            return false;
          }
        }
        if (options.from !== undefined && post.created_at < options.from) {
          return false;
        }
        if (options.to !== undefined && post.created_at >= options.to) {
          return false;
        }
        if (!options.cursor) {
          return true;
        }
        return (
          post.created_at < options.cursor.createdAt ||
          (post.created_at === options.cursor.createdAt &&
            post.id < options.cursor.id)
        );
      })
      .sort((a, b) =>
        b.created_at - a.created_at || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0),
      )
      .slice(0, options.limit)
      .map((post) => {
        const likeSet = this.likes.get(post.id) ?? new Set<string>();
        return {
          ...post,
          like_count: likeSet.size,
          liked_by_me: likeSet.has(options.viewerUserId) ? 1 : 0,
        };
      });
    return rows;
  }

  async listPhotosForPosts(postIds: string[]): Promise<PhotoRow[]> {
    return postIds.flatMap((id) => this.photos.get(id) ?? []);
  }

  async findPhotoById(photoId: string): Promise<PhotoRow | null> {
    for (const photo of this.photoKeys.values()) {
      if (photo.id === photoId) {
        return photo;
      }
    }
    return null;
  }

  async isPhotoKeyUsed(r2Key: string): Promise<boolean> {
    return this.photoKeys.has(r2Key);
  }

  async likePost(postId: string, userId: string): Promise<void> {
    const likeSet = this.likes.get(postId) ?? new Set<string>();
    likeSet.add(userId);
    this.likes.set(postId, likeSet);
  }

  async unlikePost(postId: string, userId: string): Promise<void> {
    this.likes.get(postId)?.delete(userId);
  }

  async getLikeSummary(
    postId: string,
    viewerUserId: string,
  ): Promise<PostLikes> {
    const likeSet = this.likes.get(postId) ?? new Set<string>();
    return { count: likeSet.size, likedByMe: likeSet.has(viewerUserId) };
  }
}

class FakeMediaStore implements MediaStore {
  readonly objects = new Map<
    string,
    { bytes: Uint8Array; contentType: string; etag: string }
  >();

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    this.objects.set(key, {
      bytes: new Uint8Array(bytes),
      contentType,
      etag: `etag-${key}`,
    });
  }

  async head(key: string): Promise<boolean> {
    return this.objects.has(key);
  }

  async get(key: string): Promise<StoredMedia | null> {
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

class FakeAuthorDirectory implements AuthorDirectory {
  private readonly users = new Map<string, AuthorDirectoryUser>();

  constructor(users: AuthorDirectoryUser[]) {
    for (const user of users) {
      this.users.set(user.id, user);
    }
  }

  async findByIds(ids: string[]): Promise<Map<string, AuthorDirectoryUser>> {
    const result = new Map<string, AuthorDirectoryUser>();
    for (const id of ids) {
      const user = this.users.get(id);
      if (user) {
        result.set(id, user);
      }
    }
    return result;
  }
}

function createHarness(options: {
  mediaCdnBaseUrl?: string;
  now?: () => number;
  newId?: () => string;
} = {}) {
  const repository = new FakePostsRepository();
  const media = new FakeMediaStore();
  const directory = new FakeAuthorDirectory([testUser, otherUser]);
  let ids = 0;
  const service = new PostService({
    repository,
    authorDirectory: directory,
    media,
    mediaCdnBaseUrl: options.mediaCdnBaseUrl,
    now: options.now,
    newId: options.newId ?? (() => `id-${++ids}`),
  });
  return { repository, media, directory, service };
}

function createTestApp(
  service: PostService,
  user: { id: string; email: string; createdAt: number } = testUser,
) {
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
    c.set("user", user);
    await next();
  };
  app.route(
    "/api/v1",
    createPostsRouter(() => service, { requireAuth }),
  );
  return app;
}

async function uploadJpeg(app: Hono<AppEnv>) {
  const response = await app.request(
    "http://localhost/api/v1/uploads/photos",
    {
      method: "POST",
      headers: { "content-type": "image/jpeg" },
      body: jpegBytes,
    },
  );
  const payload = (await response.json()) as {
    id: string;
    r2Key: string;
    contentType: string;
    sizeBytes: number;
  };
  return { response, payload };
}

describe("post model backend", () => {
  it("requires authentication on post routes", async () => {
    const { service } = createHarness();
    const app = new Hono<AppEnv>();
    app.route("/api/v1", createPostsRouter(() => service));
    const response = await app.request(
      "http://localhost/api/v1/posts",
      {},
      {
        APP_ENV: "test",
        AUTH_DB: {} as D1Database,
        ASFALOTH_DB: {} as D1Database,
        ASFALOTH_R2: {} as R2Bucket,
      },
    );
    expect(response.status).toBe(401);
  });

  it("uploads valid images to R2 with an author-scoped key", async () => {
    const { service, media } = createHarness();
    const app = createTestApp(service);
    const { response, payload } = await uploadJpeg(app);

    expect(response.status).toBe(201);
    expect(payload).toEqual({
      id: "id-1",
      r2Key: "photos/author-1/id-1.jpg",
      contentType: "image/jpeg",
      sizeBytes: jpegBytes.byteLength,
    });
    expect(media.objects.has("photos/author-1/id-1.jpg")).toBe(true);
  });

  it("rejects invalid upload types, signatures, and sizes", async () => {
    const { service } = createHarness();
    const app = createTestApp(service);

    const wrongType = await app.request(
      "http://localhost/api/v1/uploads/photos",
      {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: jpegBytes,
      },
    );
    expect(wrongType.status).toBe(400);
    expect(await wrongType.json()).toMatchObject({ code: "invalid-image" });

    const wrongSignature = await app.request(
      "http://localhost/api/v1/uploads/photos",
      {
        method: "POST",
        headers: { "content-type": "image/png" },
        body: jpegBytes,
      },
    );
    expect(wrongSignature.status).toBe(400);
    expect(await wrongSignature.json()).toMatchObject({ code: "invalid-image" });

    await expect(
      service.uploadPhoto({
        ownerId: testUser.id,
        contentTypeHeader: "image/jpeg",
        bytes: new Uint8Array(MAX_PHOTO_BYTES + 1),
      }),
    ).rejects.toMatchObject({ status: 413, code: "payload-too-large" });
  });

  it("creates a post with manual per-photo calories", async () => {
    const { service } = createHarness({ now: () => 1797567600 });
    const app = createTestApp(service);
    const { payload: uploaded } = await uploadJpeg(app);

    const response = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mealType: "lunch",
        photos: [{ r2Key: uploaded.r2Key, totalCalories: 420 }],
      }),
    });
    const post = (await response.json()) as PostResponse;

    expect(response.status).toBe(201);
    expect(post).toMatchObject({
      id: "id-2",
      author: {
        id: testUser.id,
        displayName: "linyi",
        avatar: { initial: "L", bgColor: "#F0ABFC" },
      },
      createdAt: 1797567600,
      mealType: "lunch",
      totalCalories: 420,
      likes: { count: 0, likedByMe: false },
    });
    expect(post.photos).toEqual([
      {
        id: "id-1",
        r2Key: "photos/author-1/id-1.jpg",
        position: 0,
        totalCalories: 420,
        caloriesSource: "manual",
        llmResults: [],
        contentUrl: "http://localhost/api/v1/photos/id-1/content",
      },
    ]);
  });

  it("validates create-post input and photo ownership/uniqueness", async () => {
    const { service } = createHarness();
    const app = createTestApp(service);
    const { payload: uploaded } = await uploadJpeg(app);

    const badCalories = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [{ r2Key: uploaded.r2Key, totalCalories: -1 }],
      }),
    });
    expect(badCalories.status).toBe(400);

    const badMealType = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mealType: "brunch",
        photos: [{ r2Key: uploaded.r2Key, totalCalories: 100 }],
      }),
    });
    expect(badMealType.status).toBe(400);

    const wrongOwner = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [{ r2Key: "photos/author-2/someone-else.jpg", totalCalories: 100 }],
      }),
    });
    expect(wrongOwner.status).toBe(400);
    expect(await wrongOwner.json()).toMatchObject({ code: "invalid-photo-key" });

    const missingObject = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [
          { r2Key: "photos/author-1/missing.jpg", totalCalories: 100 },
        ],
      }),
    });
    expect(missingObject.status).toBe(400);
    expect(await missingObject.json()).toMatchObject({ code: "photo-not-found" });

    const created = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [{ r2Key: uploaded.r2Key, totalCalories: 100 }],
      }),
    });
    expect(created.status).toBe(201);

    const duplicate = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [{ r2Key: uploaded.r2Key, totalCalories: 100 }],
      }),
    });
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: "photo-already-used" });
  });

  it("lists posts by time with cursor pagination, likes, and author avatars", async () => {
    let now = 1797567000;
    const { service, media, repository } = createHarness({ now: () => now });
    const app = createTestApp(service);

    const { payload: firstUpload } = await uploadJpeg(app);
    const first = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mealType: "breakfast",
        photos: [{ r2Key: firstUpload.r2Key, totalCalories: 200 }],
      }),
    });
    expect(first.status).toBe(201);

    media.objects.set("photos/author-2/photo-a.jpg", {
      bytes: jpegBytes,
      contentType: "image/jpeg",
      etag: "etag-a",
    });
    now += 60;
    const secondPost = await service.createPost({
      author: otherUser,
      input: {
        mealType: "dinner",
        photos: [
          { r2Key: "photos/author-2/photo-a.jpg", totalCalories: 300 },
        ],
      },
      origin: "http://localhost",
    });

    now += 60;
    const { payload: thirdUpload } = await uploadJpeg(app);
    const third = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [{ r2Key: thirdUpload.r2Key, totalCalories: 500 }],
      }),
    });
    expect(third.status).toBe(201);

    const badLimit = await app.request(
      "http://localhost/api/v1/posts?limit=0",
    );
    expect(badLimit.status).toBe(400);

    const page1 = await app.request("http://localhost/api/v1/posts?limit=2");
    const body1 = (await page1.json()) as PostListResponse;
    expect(page1.status).toBe(200);
    expect(body1.items).toHaveLength(2);
    expect(body1.items[0].id).toBe("id-5");
    expect(body1.items[1]).toEqual(secondPost);
    expect(body1.items[1].author.avatar).toEqual({
      initial: "D",
      bgColor: "#C4B5FD",
    });
    expect(body1.nextCursor).toEqual(expect.any(String));

    const page2 = await app.request(
      `http://localhost/api/v1/posts?limit=2&cursor=${encodeURIComponent(body1.nextCursor!)}`,
    );
    const body2 = (await page2.json()) as PostListResponse;
    expect(page2.status).toBe(200);
    expect(body2.items).toHaveLength(1);
    expect(body2.nextCursor).toBeNull();

    const postId = body1.items[0].id;
    const like1 = await app.request(
      `http://localhost/api/v1/posts/${postId}/like`,
      { method: "PUT" },
    );
    expect(like1.status).toBe(200);
    expect(await like1.json()).toEqual({
      likes: { count: 1, likedByMe: true },
    });
    const like2 = await app.request(
      `http://localhost/api/v1/posts/${postId}/like`,
      { method: "PUT" },
    );
    expect(await like2.json()).toEqual({
      likes: { count: 1, likedByMe: true },
    });

    const detail = await app.request(
      `http://localhost/api/v1/posts/${postId}`,
    );
    const detailBody = (await detail.json()) as PostResponse;
    expect(detailBody.likes).toEqual({ count: 1, likedByMe: true });

    const storedPhotos = repository.photos.get(postId)!;
    storedPhotos[0]!.llm_results_json = JSON.stringify([
      { name: "橙香核桃沙拉", calories: 500 },
    ]);
    storedPhotos[0]!.calories_source = "llm";
    const withRecognition = await app.request(
      `http://localhost/api/v1/posts/${postId}`,
    );
    const recognitionBody = (await withRecognition.json()) as PostResponse;
    expect(recognitionBody.photos[0]!.llmResults).toEqual([
      { name: "橙香核桃沙拉", calories: 500 },
    ]);

    const unlike = await app.request(
      `http://localhost/api/v1/posts/${postId}/like`,
      { method: "DELETE" },
    );
    expect(await unlike.json()).toEqual({
      likes: { count: 0, likedByMe: false },
    });
  });

  it("filters the post list by mine and date range with cursor pagination", async () => {
    let now = 1797567000;
    const { service, media, repository } = createHarness({ now: () => now });
    const app = createTestApp(service);

    const { payload: uploadA } = await uploadJpeg(app);
    const ownFirst = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mealType: "breakfast",
        photos: [{ r2Key: uploadA.r2Key, totalCalories: 200 }],
      }),
    });
    expect(ownFirst.status).toBe(201);

    now += 3600;
    media.objects.set("photos/author-2/photo-b.jpg", {
      bytes: jpegBytes,
      contentType: "image/jpeg",
      etag: "etag-b",
    });
    const otherPost = await service.createPost({
      author: otherUser,
      input: {
        mealType: "lunch",
        photos: [
          { r2Key: "photos/author-2/photo-b.jpg", totalCalories: 300 },
        ],
      },
      origin: "http://localhost",
    });
    expect(otherPost.id).toBeTruthy();

    now += 3600;
    const { payload: uploadB } = await uploadJpeg(app);
    const ownSecond = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        mealType: "dinner",
        photos: [{ r2Key: uploadB.r2Key, totalCalories: 500 }],
      }),
    });
    expect(ownSecond.status).toBe(201);

    repository.teammatesByViewer.set(
      testUser.id,
      new Set([testUser.id, otherUser.id]),
    );
    const teamFeed = await app.request("http://localhost/api/v1/posts?team=true");
    const teamFeedBody = (await teamFeed.json()) as PostListResponse;
    expect(teamFeed.status).toBe(200);
    expect(teamFeedBody.items).toHaveLength(3);

    const mine = await app.request("http://localhost/api/v1/posts?mine=true");
    const mineBody = (await mine.json()) as PostListResponse;
    expect(mine.status).toBe(200);
    expect(mineBody.items).toHaveLength(2);
    expect(mineBody.items.every((item) => item.author.id === testUser.id)).toBe(
      true,
    );
    expect(mineBody.items[0]!.createdAt).toBeGreaterThan(
      mineBody.items[1]!.createdAt,
    );

    const from = 1797567000 + 3600;
    const to = 1797567000 + 7200 + 1;
    const ranged = await app.request(
      `http://localhost/api/v1/posts?mine=true&from=${from}&to=${to}`,
    );
    const rangedBody = (await ranged.json()) as PostListResponse;
    expect(ranged.status).toBe(200);
    expect(rangedBody.items).toHaveLength(1);
    expect(rangedBody.items[0]!.mealType).toBe("dinner");

    const pagedFirst = await app.request(
      "http://localhost/api/v1/posts?mine=true&limit=1",
    );
    const pagedFirstBody = (await pagedFirst.json()) as PostListResponse;
    expect(pagedFirstBody.items).toHaveLength(1);
    expect(pagedFirstBody.nextCursor).toEqual(expect.any(String));
    const pagedSecond = await app.request(
      `http://localhost/api/v1/posts?mine=true&limit=1&cursor=${encodeURIComponent(pagedFirstBody.nextCursor!)}`,
    );
    const pagedSecondBody = (await pagedSecond.json()) as PostListResponse;
    expect(pagedSecondBody.items).toHaveLength(1);
    expect(pagedSecondBody.nextCursor).toBeNull();

    const badMine = await app.request("http://localhost/api/v1/posts?mine=maybe");
    expect(badMine.status).toBe(400);
    const badTeam = await app.request("http://localhost/api/v1/posts?team=maybe");
    expect(badTeam.status).toBe(400);
    const badFrom = await app.request("http://localhost/api/v1/posts?from=abc");
    expect(badFrom.status).toBe(400);
    const reversedRange = await app.request(
      "http://localhost/api/v1/posts?from=20&to=10",
    );
    expect(reversedRange.status).toBe(400);
  });

  it("uses the CDN base URL for contentUrl when configured", async () => {
    const { service } = createHarness({
      mediaCdnBaseUrl: "https://cdn-asfaloth.ebichu.cc/",
    });
    const app = createTestApp(service);
    const { payload: uploaded } = await uploadJpeg(app);
    const response = await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [{ r2Key: uploaded.r2Key, totalCalories: 100 }],
      }),
    });
    const post = (await response.json()) as PostResponse;
    expect(post.photos[0]!.contentUrl).toBe(
      "https://cdn-asfaloth.ebichu.cc/photos/author-1/id-1.jpg",
    );
  });

  it("streams photo content from R2 and returns 404 for missing posts/photos", async () => {
    const { service } = createHarness();
    const app = createTestApp(service);
    const { payload: uploaded } = await uploadJpeg(app);
    await app.request("http://localhost/api/v1/posts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        photos: [{ r2Key: uploaded.r2Key, totalCalories: 100 }],
      }),
    });

    const content = await app.request(
      `http://localhost/api/v1/photos/${uploaded.id}/content`,
    );
    expect(content.status).toBe(200);
    expect(content.headers.get("content-type")).toBe("image/jpeg");
    expect(Array.from(new Uint8Array(await content.arrayBuffer()))).toEqual(
      Array.from(jpegBytes),
    );

    const missingPhoto = await app.request(
      "http://localhost/api/v1/photos/does-not-exist/content",
    );
    expect(missingPhoto.status).toBe(404);

    const missingPost = await app.request(
      "http://localhost/api/v1/posts/does-not-exist",
    );
    expect(missingPost.status).toBe(404);

    const missingLike = await app.request(
      "http://localhost/api/v1/posts/does-not-exist/like",
      { method: "PUT" },
    );
    expect(missingLike.status).toBe(404);
  });
});

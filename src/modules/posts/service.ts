import { avatarFor } from "@ebichu-cc/auth";

import { ApiError } from "../../lib/api-error";
import type { AuthorDirectory } from "../users/auth-directory";
import {
  MAX_PHOTO_BYTES,
  matchesImageSignature,
  normalizePhotoContentType,
  type MediaStore,
  type StoredMedia,
} from "./media";
import type { PostsRepository } from "./repository";
import type {
  AuthorSummary,
  CreatePostInput,
  LlmFoodResult,
  PhotoRow,
  PostLikes,
  PostListResponse,
  PostPhotoResponse,
  PostResponse,
  PostRow,
  PostWithLikesRow,
  UploadedPhoto,
} from "./types";
import {
  encodeCursor,
  parseCreatePostInput,
  parseCursor,
  parseLimit,
  parseMineQuery,
  parseOwnedPhotoKey,
  parseTeamQuery,
  parseTimestampQuery,
} from "./validation";

export interface PostServiceDeps {
  repository: PostsRepository;
  authorDirectory: AuthorDirectory;
  media: MediaStore;
  mediaCdnBaseUrl?: string;
  now?: () => number;
  newId?: () => string;
}

export interface PostAuthorInput {
  id: string;
  email: string;
}

function parseLlmResults(raw: string): LlmFoodResult[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    const results: LlmFoodResult[] = [];
    for (const item of parsed) {
      if (
        typeof item === "object" &&
        item !== null &&
        "name" in item &&
        "calories" in item &&
        typeof item.name === "string" &&
        typeof item.calories === "number"
      ) {
        results.push({ name: item.name, calories: item.calories });
      }
    }
    return results;
  } catch {
    return [];
  }
}

export class PostService {
  private readonly repository: PostsRepository;
  private readonly authorDirectory: AuthorDirectory;
  private readonly media: MediaStore;
  private readonly mediaCdnBaseUrl: string | undefined;
  private readonly nowFn: (() => number) | undefined;
  private readonly newIdFn: (() => string) | undefined;

  constructor(deps: PostServiceDeps) {
    this.repository = deps.repository;
    this.authorDirectory = deps.authorDirectory;
    this.media = deps.media;
    this.mediaCdnBaseUrl = deps.mediaCdnBaseUrl;
    this.nowFn = deps.now;
    this.newIdFn = deps.newId;
  }

  private nowSeconds(): number {
    return this.nowFn ? this.nowFn() : Math.floor(Date.now() / 1000);
  }

  private newId(): string {
    return this.newIdFn ? this.newIdFn() : crypto.randomUUID();
  }

  async uploadPhoto(input: {
    ownerId: string;
    contentTypeHeader: string | undefined;
    bytes: Uint8Array;
  }): Promise<UploadedPhoto> {
    const normalized = normalizePhotoContentType(input.contentTypeHeader);
    if (!normalized) {
      throw new ApiError(
        400,
        "invalid-image",
        "Content-Type must be image/jpeg, image/png, or image/webp",
      );
    }
    if (input.bytes.byteLength === 0) {
      throw new ApiError(400, "invalid-image", "Image body is empty");
    }
    if (input.bytes.byteLength > MAX_PHOTO_BYTES) {
      throw new ApiError(
        413,
        "payload-too-large",
        "Photo exceeds the 10 MiB limit",
      );
    }
    if (!matchesImageSignature(input.bytes, normalized.contentType)) {
      throw new ApiError(
        400,
        "invalid-image",
        "File content does not match image content type",
      );
    }

    const id = this.newId();
    const r2Key = `photos/${input.ownerId}/${id}.${normalized.extension}`;
    await this.media.put(r2Key, input.bytes, normalized.contentType);
    return {
      id,
      r2Key,
      contentType: normalized.contentType,
      sizeBytes: input.bytes.byteLength,
    };
  }

  async createPost(input: {
    author: PostAuthorInput;
    input: unknown;
    origin: string;
  }): Promise<PostResponse> {
    const parsed: CreatePostInput = parseCreatePostInput(input.input);
    const seenKeys = new Set<string>();
    const photoRows: Array<{
      id: string;
      r2Key: string;
      position: number;
      totalCalories: number;
    }> = [];

    for (let index = 0; index < parsed.photos.length; index += 1) {
      const photo = parsed.photos[index]!;
      if (seenKeys.has(photo.r2Key)) {
        throw new ApiError(
          409,
          "photo-already-used",
          "A photo can only be attached once",
        );
      }
      const owned = parseOwnedPhotoKey(photo.r2Key, input.author.id);
      if (!owned) {
        throw new ApiError(
          400,
          "invalid-photo-key",
          "Photo key is not owned by the current user",
        );
      }
      if (await this.repository.isPhotoKeyUsed(photo.r2Key)) {
        throw new ApiError(
          409,
          "photo-already-used",
          "Photo has already been attached to a post",
        );
      }
      if (!(await this.media.head(photo.r2Key))) {
        throw new ApiError(
          400,
          "photo-not-found",
          "Uploaded photo does not exist",
        );
      }
      seenKeys.add(photo.r2Key);
      photoRows.push({
        id: owned.photoId,
        r2Key: photo.r2Key,
        position: index,
        totalCalories: photo.totalCalories,
      });
    }

    const now = this.nowSeconds();
    const postId = this.newId();
    const post: PostRow = {
      id: postId,
      author_id: input.author.id,
      meal_type: parsed.mealType,
      created_at: now,
      updated_at: now,
    };

    try {
      await this.repository.createPost(
        {
          id: post.id,
          authorId: post.author_id,
          mealType: post.meal_type,
          createdAt: post.created_at,
          updatedAt: post.updated_at,
        },
        photoRows.map((photo) => ({
          id: photo.id,
          postId,
          position: photo.position,
          r2Key: photo.r2Key,
          totalCalories: photo.totalCalories,
          caloriesSource: "manual",
          llmResultsJson: "[]",
          createdAt: now,
          updatedAt: now,
        })),
      );
    } catch (error) {
      if (String(error).includes("UNIQUE constraint failed: post_photos.r2_key")) {
        throw new ApiError(
          409,
          "photo-already-used",
          "Photo has already been attached to a post",
        );
      }
      if (String(error).includes("UNIQUE constraint failed: post_photos.id")) {
        throw new ApiError(409, "photo-already-used", "Photo id is already used");
      }
      throw error;
    }

    const photoResponses: PostPhotoResponse[] = photoRows.map((photo) => ({
      id: photo.id,
      r2Key: photo.r2Key,
      position: photo.position,
      totalCalories: photo.totalCalories,
      caloriesSource: "manual",
      llmResults: [],
      contentUrl: this.buildContentUrl(photo.id, photo.r2Key, input.origin),
    }));

    return {
      id: post.id,
      author: this.buildAuthorSummary(input.author.id, input.author.email),
      createdAt: post.created_at,
      mealType: post.meal_type,
      totalCalories: photoResponses.reduce(
        (total, photo) => total + photo.totalCalories,
        0,
      ),
      photos: photoResponses,
      likes: { count: 0, likedByMe: false },
    };
  }

  async listPosts(input: {
    viewerId: string;
    limitRaw: string | undefined;
    cursorRaw: string | undefined;
    mineRaw?: string | undefined;
    teamRaw?: string | undefined;
    fromRaw?: string | undefined;
    toRaw?: string | undefined;
    origin: string;
  }): Promise<PostListResponse> {
    const limit = parseLimit(input.limitRaw);
    const cursor = parseCursor(input.cursorRaw);
    const mine = parseMineQuery(input.mineRaw);
    const team = parseTeamQuery(input.teamRaw);
    const from = parseTimestampQuery(input.fromRaw, "from");
    const to = parseTimestampQuery(input.toRaw, "to");
    if (from !== undefined && to !== undefined && from > to) {
      throw new ApiError(
        400,
        "invalid-request",
        "from must be less than or equal to to",
      );
    }
    const rows = await this.repository.listPostsWithLikes({
      viewerUserId: input.viewerId,
      limit: limit + 1,
      cursor,
      authorId: mine ? input.viewerId : undefined,
      teamOfUserId: team ? input.viewerId : undefined,
      from,
      to,
    });
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const items = await this.buildPostResponses(pageRows, input.origin);
    const last = pageRows[pageRows.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({ createdAt: last.created_at, id: last.id })
        : null;
    return { items, nextCursor };
  }

  async getPost(input: {
    viewerId: string;
    postId: string;
    origin: string;
  }): Promise<PostResponse> {
    const row = await this.repository.findPostWithLikes(
      input.postId,
      input.viewerId,
    );
    if (!row) {
      throw new ApiError(404, "post-not-found", "Post not found");
    }
    const responses = await this.buildPostResponses([row], input.origin);
    return responses[0]!;
  }

  async setLike(input: {
    postId: string;
    userId: string;
    liked: boolean;
  }): Promise<{ likes: PostLikes }> {
    const post = await this.repository.findPostById(input.postId);
    if (!post) {
      throw new ApiError(404, "post-not-found", "Post not found");
    }
    if (input.liked) {
      await this.repository.likePost(
        input.postId,
        input.userId,
        this.nowSeconds(),
      );
    } else {
      await this.repository.unlikePost(input.postId, input.userId);
    }
    const likes = await this.repository.getLikeSummary(
      input.postId,
      input.userId,
    );
    return { likes };
  }

  async getPhotoContent(photoId: string): Promise<StoredMedia> {
    const photo = await this.repository.findPhotoById(photoId);
    if (!photo) {
      throw new ApiError(404, "photo-not-found", "Photo not found");
    }
    const stored = await this.media.get(photo.r2_key);
    if (!stored) {
      throw new ApiError(404, "photo-not-found", "Photo content not found");
    }
    return stored;
  }

  private buildAuthorSummary(id: string, email: string): AuthorSummary {
    const avatar = avatarFor(email);
    const trimmed = email.trim();
    const at = trimmed.indexOf("@");
    const local = at > 0 ? trimmed.slice(0, at) : trimmed;
    return {
      id,
      displayName: local.length > 0 ? local : null,
      avatar: { initial: avatar.initial, bgColor: avatar.bgColor },
    };
  }

  private async buildPostResponses(
    rows: PostWithLikesRow[],
    origin: string,
  ): Promise<PostResponse[]> {
    if (rows.length === 0) {
      return [];
    }
    const photos = await this.repository.listPhotosForPosts(
      rows.map((row) => row.id),
    );
    const photosByPost = new Map<string, PhotoRow[]>();
    for (const photo of photos) {
      const list = photosByPost.get(photo.post_id) ?? [];
      list.push(photo);
      photosByPost.set(photo.post_id, list);
    }

    const authors = await this.authorDirectory.findByIds(
      rows.map((row) => row.author_id),
    );

    return rows.map((row) => {
      const authorUser = authors.get(row.author_id);
      const author = this.buildAuthorSummary(
        row.author_id,
        authorUser?.email ?? "",
      );
      const postPhotos = [...(photosByPost.get(row.id) ?? [])].sort(
        (a, b) => a.position - b.position,
      );
      const photoResponses: PostPhotoResponse[] = postPhotos.map((photo) => ({
        id: photo.id,
        r2Key: photo.r2_key,
        position: photo.position,
        totalCalories: photo.total_calories,
        caloriesSource: photo.calories_source,
        llmResults: parseLlmResults(photo.llm_results_json),
        contentUrl: this.buildContentUrl(photo.id, photo.r2_key, origin),
      }));
      return {
        id: row.id,
        author,
        createdAt: row.created_at,
        mealType: row.meal_type,
        totalCalories: photoResponses.reduce(
          (total, photo) => total + photo.totalCalories,
          0,
        ),
        photos: photoResponses,
        likes: {
          count: Number(row.like_count ?? 0),
          likedByMe: Boolean(row.liked_by_me),
        },
      };
    });
  }

  private buildContentUrl(
    photoId: string,
    r2Key: string,
    origin: string,
  ): string {
    const cdnBase = this.mediaCdnBaseUrl?.trim();
    if (cdnBase) {
      const normalizedBase = cdnBase.replace(/\/+$/, "");
      const encodedKey = r2Key
        .split("/")
        .map((segment) => encodeURIComponent(segment))
        .join("/");
      return `${normalizedBase}/${encodedKey}`;
    }
    const normalizedOrigin = origin.replace(/\/+$/, "");
    return `${normalizedOrigin}/api/v1/photos/${encodeURIComponent(photoId)}/content`;
  }
}

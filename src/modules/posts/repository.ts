import type {
  Cursor,
  NewPhotoRow,
  NewPostRow,
  PhotoRow,
  PostLikes,
  PostRow,
  PostWithLikesRow,
} from "./types";

export interface PostsRepository {
  createPost(post: NewPostRow, photos: NewPhotoRow[]): Promise<void>;
  findPostById(id: string): Promise<PostRow | null>;
  findPostWithLikes(
    id: string,
    viewerUserId: string,
  ): Promise<PostWithLikesRow | null>;
  listPostsWithLikes(options: {
    viewerUserId: string;
    limit: number;
    cursor: Cursor | null;
    authorId?: string;
    teamOfUserId?: string;
    from?: number;
    to?: number;
  }): Promise<PostWithLikesRow[]>;
  listPhotosForPosts(postIds: string[]): Promise<PhotoRow[]>;
  findPhotoById(photoId: string): Promise<PhotoRow | null>;
  isPhotoKeyUsed(r2Key: string): Promise<boolean>;
  likePost(postId: string, userId: string, createdAt: number): Promise<void>;
  unlikePost(postId: string, userId: string): Promise<void>;
  getLikeSummary(postId: string, viewerUserId: string): Promise<PostLikes>;
}

const POST_SELECT = `
SELECT
  p.id,
  p.author_id,
  p.meal_type,
  p.created_at,
  p.updated_at,
  (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS like_count,
  CASE WHEN EXISTS (
    SELECT 1 FROM post_likes l2
    WHERE l2.post_id = p.id AND l2.user_id = ?
  ) THEN 1 ELSE 0 END AS liked_by_me
FROM posts p`;

const PHOTO_COLUMNS = `
  id, post_id, position, r2_key, total_calories, calories_source,
  llm_results_json, created_at, updated_at
`;

function mapPostWithLikes(row: PostWithLikesRow): PostWithLikesRow {
  return {
    ...row,
    like_count: Number(row.like_count ?? 0),
    liked_by_me: Number(row.liked_by_me ?? 0),
  };
}

export class D1PostsRepository implements PostsRepository {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  async createPost(post: NewPostRow, photos: NewPhotoRow[]): Promise<void> {
    const statements: D1PreparedStatement[] = [
      this.db
        .prepare(
          `INSERT INTO posts (id, author_id, meal_type, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .bind(
          post.id,
          post.authorId,
          post.mealType,
          post.createdAt,
          post.updatedAt,
        ),
      ...photos.map((photo) =>
        this.db
          .prepare(
            `INSERT INTO post_photos (
               id, post_id, position, r2_key, total_calories,
               calories_source, llm_results_json, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            photo.id,
            photo.postId,
            photo.position,
            photo.r2Key,
            photo.totalCalories,
            photo.caloriesSource,
            photo.llmResultsJson,
            photo.createdAt,
            photo.updatedAt,
          ),
      ),
    ];
    await this.db.batch(statements);
  }

  async findPostById(id: string): Promise<PostRow | null> {
    return this.db
      .prepare(
        `SELECT id, author_id, meal_type, created_at, updated_at
         FROM posts WHERE id = ?`,
      )
      .bind(id)
      .first<PostRow>();
  }

  async findPostWithLikes(
    id: string,
    viewerUserId: string,
  ): Promise<PostWithLikesRow | null> {
    const row = await this.db
      .prepare(`${POST_SELECT} WHERE p.id = ?`)
      .bind(viewerUserId, id)
      .first<PostWithLikesRow>();
    return row ? mapPostWithLikes(row) : null;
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
    const conditions: string[] = [];
    const bindings: (string | number)[] = [options.viewerUserId];
    if (options.authorId !== undefined) {
      conditions.push("p.author_id = ?");
      bindings.push(options.authorId);
    }
    if (options.teamOfUserId !== undefined) {
      conditions.push(
        `p.author_id IN (
           SELECT tm_other.user_id
           FROM team_members tm_self
           INNER JOIN team_members tm_other ON tm_other.team_id = tm_self.team_id
           WHERE tm_self.user_id = ?
         )`,
      );
      bindings.push(options.teamOfUserId);
    }
    if (options.from !== undefined) {
      conditions.push("p.created_at >= ?");
      bindings.push(options.from);
    }
    if (options.to !== undefined) {
      conditions.push("p.created_at < ?");
      bindings.push(options.to);
    }
    if (options.cursor) {
      conditions.push(
        "(p.created_at < ? OR (p.created_at = ? AND p.id < ?))",
      );
      bindings.push(
        options.cursor.createdAt,
        options.cursor.createdAt,
        options.cursor.id,
      );
    }
    const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const result = await this.db
      .prepare(
        `${POST_SELECT}
         ${where}
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT ?`,
      )
      .bind(...bindings, options.limit)
      .all<PostWithLikesRow>();
    return (result.results ?? []).map(mapPostWithLikes);
  }

  async listPhotosForPosts(postIds: string[]): Promise<PhotoRow[]> {
    if (postIds.length === 0) {
      return [];
    }
    const placeholders = postIds.map(() => "?").join(", ");
    const result = await this.db
      .prepare(
        `SELECT ${PHOTO_COLUMNS}
         FROM post_photos
         WHERE post_id IN (${placeholders})
         ORDER BY post_id ASC, position ASC`,
      )
      .bind(...postIds)
      .all<PhotoRow>();
    return result.results ?? [];
  }

  async findPhotoById(photoId: string): Promise<PhotoRow | null> {
    return this.db
      .prepare(`SELECT ${PHOTO_COLUMNS} FROM post_photos WHERE id = ?`)
      .bind(photoId)
      .first<PhotoRow>();
  }

  async isPhotoKeyUsed(r2Key: string): Promise<boolean> {
    const row = await this.db
      .prepare("SELECT 1 AS used FROM post_photos WHERE r2_key = ? LIMIT 1")
      .bind(r2Key)
      .first<{ used: number }>();
    return row !== null;
  }

  async likePost(
    postId: string,
    userId: string,
    createdAt: number,
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO post_likes (post_id, user_id, created_at)
         VALUES (?, ?, ?)`,
      )
      .bind(postId, userId, createdAt)
      .run();
  }

  async unlikePost(postId: string, userId: string): Promise<void> {
    await this.db
      .prepare("DELETE FROM post_likes WHERE post_id = ? AND user_id = ?")
      .bind(postId, userId)
      .run();
  }

  async getLikeSummary(
    postId: string,
    viewerUserId: string,
  ): Promise<PostLikes> {
    const row = await this.db
      .prepare(
        `SELECT
           COUNT(*) AS like_count,
           CASE WHEN EXISTS (
             SELECT 1 FROM post_likes l
             WHERE l.post_id = ? AND l.user_id = ?
           ) THEN 1 ELSE 0 END AS liked_by_me
         FROM post_likes
         WHERE post_id = ?`,
      )
      .bind(postId, viewerUserId, postId)
      .first<{ like_count: number; liked_by_me: number }>();
    return {
      count: Number(row?.like_count ?? 0),
      likedByMe: Boolean(row?.liked_by_me),
    };
  }
}

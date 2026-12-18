export interface AuthorDirectoryUser {
  id: string;
  email: string;
}

export interface AuthorDirectory {
  findByIds(ids: string[]): Promise<Map<string, AuthorDirectoryUser>>;
}

/**
 * Read-only view into the shared auth database's `users` table.
 * The auth schema is owned by `@ebichu-cc/auth`; this module never writes.
 */
export class D1AuthorDirectory implements AuthorDirectory {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  async findByIds(ids: string[]): Promise<Map<string, AuthorDirectoryUser>> {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) {
      return new Map();
    }
    const placeholders = uniqueIds.map(() => "?").join(", ");
    const result = await this.db
      .prepare(`SELECT id, email FROM users WHERE id IN (${placeholders})`)
      .bind(...uniqueIds)
      .all<{ id: string; email: string }>();
    const users = new Map<string, AuthorDirectoryUser>();
    for (const row of result.results ?? []) {
      users.set(row.id, { id: row.id, email: row.email });
    }
    return users;
  }
}

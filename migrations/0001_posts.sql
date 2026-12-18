-- Project-owned schema for the ASFALOTH_DB D1 database.
-- Apply with: pnpm exec wrangler d1 migrations apply ASFALOTH_DB --local --persist-to ../../.ebichu-state
-- Never run @ebichu-cc/auth migrations against the auth database from this repo.

CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  meal_type TEXT CHECK (meal_type IN ('breakfast', 'lunch', 'dinner', 'snack')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX posts_created_at_idx ON posts (created_at DESC, id DESC);
CREATE INDEX posts_author_created_at_idx ON posts (author_id, created_at DESC, id DESC);

CREATE TABLE post_photos (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  position INTEGER NOT NULL CHECK (position >= 0),
  r2_key TEXT NOT NULL UNIQUE,
  total_calories INTEGER NOT NULL CHECK (total_calories >= 0),
  calories_source TEXT NOT NULL DEFAULT 'manual'
    CHECK (calories_source IN ('manual', 'llm')),
  llm_results_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (post_id, position)
);

CREATE INDEX post_photos_post_id_idx ON post_photos (post_id, position);

CREATE TABLE post_likes (
  post_id TEXT NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);

CREATE INDEX post_likes_user_id_idx ON post_likes (user_id);


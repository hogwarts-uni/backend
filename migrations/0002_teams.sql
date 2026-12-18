-- Project-owned schema for teams (ASFALOTH_DB).
-- Apply with: pnpm exec wrangler d1 migrations apply ASFALOTH_DB --local --persist-to ../../.ebichu-state

CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  founder_id TEXT NOT NULL,
  invite_code TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE UNIQUE INDEX teams_name_unique_idx ON teams (name COLLATE NOCASE);
CREATE UNIQUE INDEX teams_invite_code_unique_idx ON teams (invite_code);

CREATE TABLE team_members (
  team_id TEXT NOT NULL REFERENCES teams (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (team_id, user_id)
);

CREATE INDEX team_members_user_id_idx ON team_members (user_id, joined_at DESC);
CREATE INDEX team_members_team_id_idx ON team_members (team_id, joined_at ASC);

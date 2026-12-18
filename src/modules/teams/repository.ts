import type {
  NewTeamMemberRow,
  NewTeamRow,
  TeamMemberRow,
  TeamRow,
} from "./types";

export interface TeamsRepository {
  createTeam(team: NewTeamRow, member: NewTeamMemberRow): Promise<void>;
  findTeamById(id: string): Promise<TeamRow | null>;
  findTeamByName(name: string): Promise<TeamRow | null>;
  findTeamByInviteCode(inviteCode: string): Promise<TeamRow | null>;
  listTeamsForUser(userId: string): Promise<TeamRow[]>;
  listMembersForTeams(teamIds: string[]): Promise<TeamMemberRow[]>;
  isMember(teamId: string, userId: string): Promise<boolean>;
  addMember(teamId: string, userId: string, joinedAt: number): Promise<void>;
  updateInviteCode(
    teamId: string,
    inviteCode: string,
    updatedAt: number,
  ): Promise<void>;
}

const TEAM_COLUMNS = `
  id, name, founder_id, invite_code, created_at, updated_at
`;

export class D1TeamsRepository implements TeamsRepository {
  private readonly db: D1Database;

  constructor(db: D1Database) {
    this.db = db;
  }

  async createTeam(team: NewTeamRow, member: NewTeamMemberRow): Promise<void> {
    await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO teams (
             id, name, founder_id, invite_code, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          team.id,
          team.name,
          team.founderId,
          team.inviteCode,
          team.createdAt,
          team.updatedAt,
        ),
      this.db
        .prepare(
          `INSERT INTO team_members (team_id, user_id, joined_at)
           VALUES (?, ?, ?)`,
        )
        .bind(team.id, member.userId, member.joinedAt),
    ]);
  }

  async findTeamById(id: string): Promise<TeamRow | null> {
    return this.db
      .prepare(`SELECT ${TEAM_COLUMNS} FROM teams WHERE id = ?`)
      .bind(id)
      .first<TeamRow>();
  }

  async findTeamByName(name: string): Promise<TeamRow | null> {
    return this.db
      .prepare(
        `SELECT ${TEAM_COLUMNS} FROM teams WHERE name = ? COLLATE NOCASE LIMIT 1`,
      )
      .bind(name)
      .first<TeamRow>();
  }

  async findTeamByInviteCode(inviteCode: string): Promise<TeamRow | null> {
    return this.db
      .prepare(`SELECT ${TEAM_COLUMNS} FROM teams WHERE invite_code = ? LIMIT 1`)
      .bind(inviteCode)
      .first<TeamRow>();
  }

  async listTeamsForUser(userId: string): Promise<TeamRow[]> {
    const result = await this.db
      .prepare(
        `SELECT
           t.id, t.name, t.founder_id, t.invite_code, t.created_at, t.updated_at
         FROM teams t
         INNER JOIN team_members tm ON tm.team_id = t.id
         WHERE tm.user_id = ?
         ORDER BY tm.joined_at DESC, t.created_at DESC, t.id DESC`,
      )
      .bind(userId)
      .all<TeamRow>();
    return result.results ?? [];
  }

  async listMembersForTeams(teamIds: string[]): Promise<TeamMemberRow[]> {
    if (teamIds.length === 0) {
      return [];
    }
    const placeholders = teamIds.map(() => "?").join(", ");
    const result = await this.db
      .prepare(
        `SELECT team_id, user_id, joined_at
         FROM team_members
         WHERE team_id IN (${placeholders})
         ORDER BY team_id ASC, joined_at ASC, user_id ASC`,
      )
      .bind(...teamIds)
      .all<TeamMemberRow>();
    return result.results ?? [];
  }

  async isMember(teamId: string, userId: string): Promise<boolean> {
    const row = await this.db
      .prepare(
        `SELECT 1 AS member FROM team_members
         WHERE team_id = ? AND user_id = ? LIMIT 1`,
      )
      .bind(teamId, userId)
      .first<{ member: number }>();
    return row !== null;
  }

  async addMember(
    teamId: string,
    userId: string,
    joinedAt: number,
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO team_members (team_id, user_id, joined_at)
         VALUES (?, ?, ?)`,
      )
      .bind(teamId, userId, joinedAt)
      .run();
  }

  async updateInviteCode(
    teamId: string,
    inviteCode: string,
    updatedAt: number,
  ): Promise<void> {
    await this.db
      .prepare(
        `UPDATE teams SET invite_code = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(inviteCode, updatedAt, teamId)
      .run();
  }
}

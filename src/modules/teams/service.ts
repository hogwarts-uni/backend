import { avatarFor } from "@ebichu-cc/auth";

import { ApiError } from "../../lib/api-error";
import type { AuthorDirectory } from "../users/auth-directory";
import type { TeamsRepository } from "./repository";
import type {
  TeamListResponse,
  TeamMemberRow,
  TeamMemberSummary,
  TeamResponse,
  TeamRow,
} from "./types";
import { parseInviteCode, parseTeamName } from "./validation";

const INVITE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const INVITE_CODE_LENGTH = 8;
const INVITE_CODE_ATTEMPTS = 10;

function generateInviteCode(): string {
  const bytes = new Uint8Array(INVITE_CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = "";
  for (const byte of bytes) {
    code += INVITE_CODE_ALPHABET[byte % INVITE_CODE_ALPHABET.length];
  }
  return code;
}

function isTeamNameUniqueError(error: unknown): boolean {
  const text = String(error);
  return (
    /UNIQUE constraint failed: teams\./i.test(text) ||
    /teams_name_unique_idx/i.test(text)
  );
}

export interface TeamUser {
  id: string;
  email?: string;
}

export interface TeamServiceDeps {
  repository: TeamsRepository;
  authorDirectory: AuthorDirectory;
  now?: () => number;
  newId?: () => string;
  newInviteCode?: () => string;
}

export class TeamService {
  private readonly repository: TeamsRepository;
  private readonly authorDirectory: AuthorDirectory;
  private readonly nowFn: (() => number) | undefined;
  private readonly newIdFn: (() => string) | undefined;
  private readonly newInviteCodeFn: (() => string) | undefined;

  constructor(deps: TeamServiceDeps) {
    this.repository = deps.repository;
    this.authorDirectory = deps.authorDirectory;
    this.nowFn = deps.now;
    this.newIdFn = deps.newId;
    this.newInviteCodeFn = deps.newInviteCode;
  }

  private nowSeconds(): number {
    return this.nowFn ? this.nowFn() : Math.floor(Date.now() / 1000);
  }

  private newId(): string {
    return this.newIdFn ? this.newIdFn() : crypto.randomUUID();
  }

  private newInviteCode(): string {
    return this.newInviteCodeFn
      ? this.newInviteCodeFn()
      : generateInviteCode();
  }

  private async generateUniqueInviteCode(): Promise<string> {
    for (let attempt = 0; attempt < INVITE_CODE_ATTEMPTS; attempt += 1) {
      const candidate = this.newInviteCode();
      if (!(await this.repository.findTeamByInviteCode(candidate))) {
        return candidate;
      }
    }
    throw new Error("Failed to generate a unique invite code");
  }

  async listTeams(input: { user: TeamUser }): Promise<TeamListResponse> {
    const rows = await this.repository.listTeamsForUser(input.user.id);
    return { teams: await this.buildTeamResponses(rows, input.user) };
  }

  async createTeam(input: {
    user: TeamUser;
    input: unknown;
  }): Promise<TeamResponse> {
    const name = parseTeamName(input.input);
    if (await this.repository.findTeamByName(name)) {
      throw new ApiError(409, "team-name-taken", "Team name is already taken");
    }

    const now = this.nowSeconds();
    const id = this.newId();
    const inviteCode = await this.generateUniqueInviteCode();
    try {
      await this.repository.createTeam(
        {
          id,
          name,
          founderId: input.user.id,
          inviteCode,
          createdAt: now,
          updatedAt: now,
        },
        { teamId: id, userId: input.user.id, joinedAt: now },
      );
    } catch (error) {
      if (isTeamNameUniqueError(error)) {
        throw new ApiError(409, "team-name-taken", "Team name is already taken");
      }
      throw error;
    }

    const row = await this.repository.findTeamById(id);
    if (!row) {
      throw new ApiError(500, "internal-error", "Failed to create team");
    }
    return (await this.buildTeamResponses([row], input.user))[0]!;
  }

  async joinTeam(input: {
    user: TeamUser;
    input: unknown;
  }): Promise<TeamResponse> {
    const inviteCode = parseInviteCode(input.input);
    const team = await this.repository.findTeamByInviteCode(inviteCode);
    if (!team) {
      throw new ApiError(404, "invalid-invite-code", "Invalid invite code");
    }
    if (!(await this.repository.isMember(team.id, input.user.id))) {
      await this.repository.addMember(
        team.id,
        input.user.id,
        this.nowSeconds(),
      );
    }
    return (await this.buildTeamResponses([team], input.user))[0]!;
  }

  async regenerateInviteCode(input: {
    user: TeamUser;
    teamId: string;
  }): Promise<TeamResponse> {
    const team = await this.repository.findTeamById(input.teamId);
    if (!team) {
      throw new ApiError(404, "team-not-found", "Team not found");
    }
    if (team.founder_id !== input.user.id) {
      throw new ApiError(
        403,
        "not-team-founder",
        "Only the team founder can regenerate the invite code",
      );
    }
    const inviteCode = await this.generateUniqueInviteCode();
    const updatedAt = this.nowSeconds();
    await this.repository.updateInviteCode(team.id, inviteCode, updatedAt);
    return (
      await this.buildTeamResponses(
        [{ ...team, invite_code: inviteCode, updated_at: updatedAt }],
        input.user,
      )
    )[0]!;
  }

  private async buildTeamResponses(
    rows: TeamRow[],
    viewer: TeamUser,
  ): Promise<TeamResponse[]> {
    if (rows.length === 0) {
      return [];
    }
    const members = await this.repository.listMembersForTeams(
      rows.map((row) => row.id),
    );
    const userIds = [...new Set(members.map((member) => member.user_id))];
    const users = await this.authorDirectory.findByIds(userIds);
    if (viewer.email) {
      users.set(viewer.id, { id: viewer.id, email: viewer.email });
    }

    const membersByTeam = new Map<string, TeamMemberRow[]>();
    for (const member of members) {
      const list = membersByTeam.get(member.team_id) ?? [];
      list.push(member);
      membersByTeam.set(member.team_id, list);
    }

    return rows.map((row) => {
      const teamMembers = [...(membersByTeam.get(row.id) ?? [])].sort((a, b) => {
        const aFounder = a.user_id === row.founder_id;
        const bFounder = b.user_id === row.founder_id;
        if (aFounder !== bFounder) {
          return aFounder ? -1 : 1;
        }
        return (
          a.joined_at - b.joined_at || a.user_id.localeCompare(b.user_id)
        );
      });
      const summaries: TeamMemberSummary[] = teamMembers.map((member) => {
        const user = users.get(member.user_id);
        const avatar = avatarFor(user?.email ?? "");
        return {
          id: member.user_id,
          displayName: null,
          avatar: { initial: avatar.initial, bgColor: avatar.bgColor },
        };
      });
      return {
        id: row.id,
        name: row.name,
        founderId: row.founder_id,
        isFounder: row.founder_id === viewer.id,
        inviteCode: row.invite_code,
        createdAt: row.created_at,
        members: summaries,
      };
    });
  }
}

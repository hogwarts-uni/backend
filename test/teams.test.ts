import { Hono, type MiddlewareHandler } from "hono";
import { describe, expect, it } from "vitest";

import { ApiError } from "../src/lib/api-error";
import { createTeamsRouter } from "../src/modules/teams/routes";
import { TeamService } from "../src/modules/teams/service";
import type { TeamsRepository } from "../src/modules/teams/repository";
import type {
  NewTeamMemberRow,
  NewTeamRow,
  TeamMemberRow,
  TeamResponse,
  TeamRow,
} from "../src/modules/teams/types";
import type {
  AuthorDirectory,
  AuthorDirectoryUser,
} from "../src/modules/users/auth-directory";
import type { AppEnv } from "../src/server/auth";

const userOne = {
  id: "user-1",
  email: "linyi@asfaloth.app",
  createdAt: 1766000000,
};
const userTwo = {
  id: "user-2",
  email: "demo@ebichu.cc",
  createdAt: 1766000000,
};
const userThree = {
  id: "user-3",
  email: "third@example.com",
  createdAt: 1766000000,
};

class FakeTeamsRepository implements TeamsRepository {
  readonly teams = new Map<string, TeamRow>();
  readonly members = new Map<string, Map<string, number>>();

  async createTeam(team: NewTeamRow, member: NewTeamMemberRow): Promise<void> {
    for (const existing of this.teams.values()) {
      if (existing.name.toLowerCase() === team.name.toLowerCase()) {
        throw new Error("UNIQUE constraint failed: teams.name");
      }
    }
    this.teams.set(team.id, {
      id: team.id,
      name: team.name,
      founder_id: team.founderId,
      invite_code: team.inviteCode,
      created_at: team.createdAt,
      updated_at: team.updatedAt,
    });
    const map = new Map<string, number>();
    map.set(member.userId, member.joinedAt);
    this.members.set(team.id, map);
  }

  async findTeamById(id: string): Promise<TeamRow | null> {
    return this.teams.get(id) ?? null;
  }

  async findTeamByName(name: string): Promise<TeamRow | null> {
    const needle = name.toLowerCase();
    for (const team of this.teams.values()) {
      if (team.name.toLowerCase() === needle) {
        return team;
      }
    }
    return null;
  }

  async findTeamByInviteCode(inviteCode: string): Promise<TeamRow | null> {
    for (const team of this.teams.values()) {
      if (team.invite_code === inviteCode) {
        return team;
      }
    }
    return null;
  }

  async listTeamsForUser(userId: string): Promise<TeamRow[]> {
    const rows: Array<{ team: TeamRow; joinedAt: number }> = [];
    for (const team of this.teams.values()) {
      const joinedAt = this.members.get(team.id)?.get(userId);
      if (joinedAt !== undefined) {
        rows.push({ team, joinedAt });
      }
    }
    return rows
      .sort(
        (a, b) =>
          b.joinedAt - a.joinedAt ||
          b.team.created_at - a.team.created_at ||
          b.team.id.localeCompare(a.team.id),
      )
      .map((row) => row.team);
  }

  async listMembersForTeams(teamIds: string[]): Promise<TeamMemberRow[]> {
    return teamIds.flatMap((teamId) =>
      [...(this.members.get(teamId) ?? new Map<string, number>()).entries()]
        .sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0]))
        .map(([userId, joinedAt]) => ({
          team_id: teamId,
          user_id: userId,
          joined_at: joinedAt,
        })),
    );
  }

  async isMember(teamId: string, userId: string): Promise<boolean> {
    return this.members.get(teamId)?.has(userId) ?? false;
  }

  async addMember(
    teamId: string,
    userId: string,
    joinedAt: number,
  ): Promise<void> {
    const map = this.members.get(teamId) ?? new Map<string, number>();
    if (!map.has(userId)) {
      map.set(userId, joinedAt);
    }
    this.members.set(teamId, map);
  }

  async updateInviteCode(
    teamId: string,
    inviteCode: string,
    updatedAt: number,
  ): Promise<void> {
    const team = this.teams.get(teamId);
    if (team) {
      team.invite_code = inviteCode;
      team.updated_at = updatedAt;
    }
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

function createHarness() {
  const repository = new FakeTeamsRepository();
  const directory = new FakeAuthorDirectory([userOne, userTwo, userThree]);
  let now = 1797567000;
  let idCount = 0;
  let codeCount = 0;
  const service = new TeamService({
    repository,
    authorDirectory: directory,
    now: () => now,
    newId: () => `team-${++idCount}`,
    newInviteCode: () => `CODE${String(++codeCount).padStart(4, "0")}`,
  });
  return {
    repository,
    directory,
    service,
    advance: (seconds: number) => {
      now += seconds;
    },
  };
}

function createTestApp(
  service: TeamService,
  user: { id: string; email: string; createdAt: number } = userOne,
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
  app.route("/api/v1", createTeamsRouter(() => service, { requireAuth }));
  return app;
}

async function createTeam(app: Hono<AppEnv>, name: string) {
  return app.request("http://localhost/api/v1/teams", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });
}

describe("teams backend", () => {
  it("requires authentication on all team routes", async () => {
    const { service } = createHarness();
    const app = new Hono<AppEnv>();
    app.route("/api/v1", createTeamsRouter(() => service));
    const env = {
      APP_ENV: "test",
      AUTH_DB: {} as D1Database,
      ASFALOTH_DB: {} as D1Database,
      ASFALOTH_R2: {} as R2Bucket,
    };

    const list = await app.request("http://localhost/api/v1/teams", {}, env);
    expect(list.status).toBe(401);
    const create = await app.request(
      "http://localhost/api/v1/teams",
      { method: "POST", body: "{}" },
      env,
    );
    expect(create.status).toBe(401);
  });

  it("creates a team with a normalized unique name and founder membership", async () => {
    const { service } = createHarness();
    const app = createTestApp(service);

    const created = await createTeam(app, "  早餐   小队  ");
    const body = (await created.json()) as TeamResponse;
    expect(created.status).toBe(201);
    expect(body).toMatchObject({
      id: "team-1",
      name: "早餐 小队",
      founderId: userOne.id,
      isFounder: true,
      inviteCode: "CODE0001",
      createdAt: 1797567000,
    });
    expect(body.members).toEqual([
      {
        id: userOne.id,
        displayName: null,
        avatar: { initial: "L", bgColor: expect.any(String) },
      },
    ]);

    const duplicate = await createTeam(app, "早餐 小队");
    expect(duplicate.status).toBe(409);
    expect(await duplicate.json()).toMatchObject({ code: "team-name-taken" });

    const caseDuplicate = await createTeam(app, "Lunch Club");
    expect(caseDuplicate.status).toBe(201);
    const caseDup = await createTeam(app, "lunch club");
    expect(caseDup.status).toBe(409);

    const empty = await createTeam(app, "   ");
    expect(empty.status).toBe(400);
    const tooLong = await createTeam(app, "a".repeat(41));
    expect(tooLong.status).toBe(400);
  });

  it("joins with a reusable invite code idempotently and lists joined teams", async () => {
    const { service, advance } = createHarness();
    const ownerApp = createTestApp(service, userOne);
    const created = await createTeam(ownerApp, "早餐小队");
    const team = (await created.json()) as TeamResponse;

    const memberApp = createTestApp(service, userTwo);
    const invalid = await memberApp.request(
      "http://localhost/api/v1/teams/join",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: "NOPE0000" }),
      },
    );
    expect(invalid.status).toBe(404);
    expect(await invalid.json()).toMatchObject({ code: "invalid-invite-code" });

    const join = await memberApp.request(
      "http://localhost/api/v1/teams/join",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: ` ${team.inviteCode.toLowerCase()} ` }),
      },
    );
    const joined = (await join.json()) as TeamResponse;
    expect(join.status).toBe(200);
    expect(joined.isFounder).toBe(false);
    expect(joined.members.map((member) => member.id)).toEqual([
      userOne.id,
      userTwo.id,
    ]);
    expect(joined.members[1]!.avatar.initial).toBe("D");

    advance(60);
    const joinAgain = await memberApp.request(
      "http://localhost/api/v1/teams/join",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: team.inviteCode }),
      },
    );
    const joinedAgain = (await joinAgain.json()) as TeamResponse;
    expect(joinAgain.status).toBe(200);
    expect(joinedAgain.members).toHaveLength(2);

    await createTeam(ownerApp, "另一个团队");
    const list = await memberApp.request("http://localhost/api/v1/teams");
    const listBody = (await list.json()) as { teams: TeamResponse[] };
    expect(list.status).toBe(200);
    expect(listBody.teams).toHaveLength(1);
    expect(listBody.teams[0]!.id).toBe("team-1");
    expect(listBody.teams[0]!.isFounder).toBe(false);

    const ownerList = await ownerApp.request("http://localhost/api/v1/teams");
    const ownerListBody = (await ownerList.json()) as {
      teams: TeamResponse[];
    };
    expect(ownerListBody.teams).toHaveLength(2);
    expect(ownerListBody.teams.every((item) => item.isFounder)).toBe(true);
  });

  it("allows only the founder to regenerate the invite code and invalidates the old code", async () => {
    const { service } = createHarness();
    const ownerApp = createTestApp(service, userOne);
    const created = await createTeam(ownerApp, "早餐小队");
    const team = (await created.json()) as TeamResponse;

    const memberApp = createTestApp(service, userTwo);
    await memberApp.request("http://localhost/api/v1/teams/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ inviteCode: team.inviteCode }),
    });

    const forbidden = await memberApp.request(
      `http://localhost/api/v1/teams/${team.id}/invite-code`,
      { method: "POST" },
    );
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ code: "not-team-founder" });

    const regenerated = await ownerApp.request(
      `http://localhost/api/v1/teams/${team.id}/invite-code`,
      { method: "POST" },
    );
    const updated = (await regenerated.json()) as TeamResponse;
    expect(regenerated.status).toBe(200);
    expect(updated.inviteCode).toBe("CODE0002");
    expect(updated.inviteCode).not.toBe(team.inviteCode);

    const thirdApp = createTestApp(service, userThree);
    const oldCode = await thirdApp.request(
      "http://localhost/api/v1/teams/join",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: team.inviteCode }),
      },
    );
    expect(oldCode.status).toBe(404);

    const newCode = await thirdApp.request(
      "http://localhost/api/v1/teams/join",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ inviteCode: updated.inviteCode }),
      },
    );
    expect(newCode.status).toBe(200);

    const missing = await ownerApp.request(
      "http://localhost/api/v1/teams/does-not-exist/invite-code",
      { method: "POST" },
    );
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ code: "team-not-found" });
  });
});

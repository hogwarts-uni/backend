import { Hono, type Context, type MiddlewareHandler } from "hono";

import { ApiError } from "../../lib/api-error";
import { auth, type AppEnv } from "../../server/auth";
import type { TeamService } from "./service";

export interface TeamsRouterOptions {
  requireAuth?: MiddlewareHandler<AppEnv>;
}

function currentUser(c: Context<AppEnv>) {
  const user = c.get("user");
  if (!user) {
    throw new ApiError(401, "invalid-session", "Unauthorized");
  }
  return user;
}

async function readJsonBody(c: Context<AppEnv>): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ApiError(400, "invalid-request", "Request body must be valid JSON");
  }
}

export function createTeamsRouter(
  serviceFor: (c: Context<AppEnv>) => TeamService,
  options: TeamsRouterOptions = {},
): Hono<AppEnv> {
  const requireAuth = options.requireAuth ?? auth.require;
  const router = new Hono<AppEnv>();

  router.get("/teams", requireAuth, async (c) => {
    const user = currentUser(c);
    const list = await serviceFor(c).listTeams({
      user: { id: user.id, email: user.email },
    });
    return c.json(list);
  });

  router.post("/teams", requireAuth, async (c) => {
    const user = currentUser(c);
    const body = await readJsonBody(c);
    const team = await serviceFor(c).createTeam({
      user: { id: user.id, email: user.email },
      input: body,
    });
    return c.json(team, 201);
  });

  router.post("/teams/join", requireAuth, async (c) => {
    const user = currentUser(c);
    const body = await readJsonBody(c);
    const team = await serviceFor(c).joinTeam({
      user: { id: user.id, email: user.email },
      input: body,
    });
    return c.json(team);
  });

  router.post("/teams/:teamId/invite-code", requireAuth, async (c) => {
    const user = currentUser(c);
    const team = await serviceFor(c).regenerateInviteCode({
      user: { id: user.id, email: user.email },
      teamId: c.req.param("teamId"),
    });
    return c.json(team);
  });

  return router;
}

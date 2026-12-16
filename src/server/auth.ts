import { createAuth } from "@ebichu-cc/auth";
import { createD1SessionRepository, createD1UserRepository } from "@ebichu-cc/auth/d1";
import { createHonoAuth, type AuthVariables } from "@ebichu-cc/auth/hono";

export type Bindings = {
  APP_ENV: string;
  AUTH_DB: D1Database;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: AuthVariables;
};

export const getAuth = (c: { env: Bindings }) =>
  createAuth({
    users: createD1UserRepository(c.env.AUTH_DB),
    sessions: createD1SessionRepository(c.env.AUTH_DB),
  });

export const auth = createHonoAuth<AppEnv>({
  getAuth,
});

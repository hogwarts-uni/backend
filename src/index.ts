import { AuthError, createAuth } from "@ebichu-cc/auth";
import { createD1SessionRepository, createD1UserRepository } from "@ebichu-cc/auth/d1";
import { createHonoAuth, jsonSession, type AuthVariables } from "@ebichu-cc/auth/hono";
import { Hono, type Context } from "hono";

type Bindings = {
  APP_ENV: string;
  AUTH_DB: D1Database;
};

type Env = {
  Bindings: Bindings;
  Variables: AuthVariables;
};

const app = new Hono<Env>();

const getAuth = (c: { env: Bindings }) =>
  createAuth({
    users: createD1UserRepository(c.env.AUTH_DB),
    sessions: createD1SessionRepository(c.env.AUTH_DB),
  });

const auth = createHonoAuth<Env>({
  getAuth,
});

app.use("/api/v1/*", auth.attach);

async function readJsonObject(c: Context<Env>): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await c.req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return null;
    }
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

function badRequest(c: Context<Env>, message: string) {
  return c.json({ error: message, code: "invalid-request" }, 400);
}

function authErrorStatus(code: AuthError["code"]): 400 | 401 | 409 {
  switch (code) {
    case "invalid-email":
    case "weak-password":
      return 400;
    case "email-taken":
      return 409;
    case "invalid-credentials":
    case "invalid-session":
      return 401;
  }
}

app.get("/health", (c) => c.json({ status: "ok", environment: c.env.APP_ENV }));

app.post("/api/v1/auth/register", async (c) => {
  const body = await readJsonObject(c);
  if (!body || typeof body.email !== "string" || typeof body.password !== "string") {
    return badRequest(c, "email and password are required");
  }
  const session = await getAuth(c).register({ email: body.email, password: body.password });
  return jsonSession(session, 201);
});

app.post("/api/v1/auth/login", async (c) => {
  const body = await readJsonObject(c);
  if (!body || typeof body.email !== "string" || typeof body.password !== "string") {
    return badRequest(c, "email and password are required");
  }
  const session = await getAuth(c).login({ email: body.email, password: body.password });
  return jsonSession(session);
});

app.get("/api/v1/me", auth.require, (c) => c.json({ user: c.get("user") }));

app.post("/api/v1/auth/logout", async (c) => {
  const token = auth.readToken(c);
  if (token) {
    await getAuth(c).logout(token);
  }
  auth.clearSessionCookie(c);
  return c.json({ success: true });
});

app.post("/api/v1/auth/change-password", auth.require, async (c) => {
  const token = auth.readToken(c);
  if (!token) {
    return c.json({ error: "Unauthorized", code: "invalid-session" }, 401);
  }
  const body = await readJsonObject(c);
  if (!body || typeof body.currentPassword !== "string" || typeof body.newPassword !== "string") {
    return badRequest(c, "currentPassword and newPassword are required");
  }
  const session = await getAuth(c).changePassword({
    token,
    currentPassword: body.currentPassword,
    newPassword: body.newPassword,
  });
  return jsonSession(session);
});

app.onError((error, c) => {
  if (error instanceof AuthError) {
    return c.json({ error: error.message, code: error.code }, authErrorStatus(error.code));
  }
  console.error(error);
  return c.json({ error: "Internal server error", code: "internal-error" }, 500);
});

export default app;

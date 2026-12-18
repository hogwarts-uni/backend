import { AuthError } from "@ebichu-cc/auth";
import { jsonSession } from "@ebichu-cc/auth/hono";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { Link, ReactRefresh, Script, ViteClient } from "vite-ssr-components/react";
import { ApiError } from "../lib/api-error";
import { createBuildsRouter } from "../modules/builds/routes";
import { BuildService } from "../modules/builds/service";
import { R2BuildStore } from "../modules/builds/store";
import { R2MediaStore } from "../modules/posts/media";
import { D1PostsRepository } from "../modules/posts/repository";
import { createPostsRouter } from "../modules/posts/routes";
import { PostService } from "../modules/posts/service";
import { D1TeamsRepository } from "../modules/teams/repository";
import { createTeamsRouter } from "../modules/teams/routes";
import { TeamService } from "../modules/teams/service";
import { D1AuthorDirectory } from "../modules/users/auth-directory";
import { auth, getAuth, type AppEnv } from "./auth";

const app = new Hono<AppEnv>();

const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

// Allow local Flutter web preview origins (random localhost ports) to call the dev API.
app.use(
  "/api/*",
  cors({
    origin: (origin) => (LOCAL_ORIGIN.test(origin) ? origin : null),
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    maxAge: 600,
  }),
);

app.use("/api/v1/*", auth.attach);

app.route(
  "/api/v1",
  createBuildsRouter(
    (c) =>
      new BuildService({
        store: new R2BuildStore(c.env.ASFALOTH_R2),
        mediaCdnBaseUrl: c.env.MEDIA_CDN_BASE_URL,
      }),
  ),
);

app.route(
  "/api/v1",
  createPostsRouter(
    (c) =>
      new PostService({
        repository: new D1PostsRepository(c.env.ASFALOTH_DB),
        authorDirectory: new D1AuthorDirectory(c.env.AUTH_DB),
        media: new R2MediaStore(c.env.ASFALOTH_R2),
        mediaCdnBaseUrl: c.env.MEDIA_CDN_BASE_URL,
      }),
  ),
);

app.route(
  "/api/v1",
  createTeamsRouter(
    (c) =>
      new TeamService({
        repository: new D1TeamsRepository(c.env.ASFALOTH_DB),
        authorDirectory: new D1AuthorDirectory(c.env.AUTH_DB),
      }),
  ),
);

async function readJsonObject(c: Context<AppEnv>): Promise<Record<string, unknown> | null> {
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

function badRequest(c: Context<AppEnv>, message: string) {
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

async function renderApp(c: Context<AppEnv>, title: string, script: ReactNode) {
  c.header("Content-Type", "text/html; charset=utf-8");
  c.header("Cache-Control", "no-store");
  return c.body(
    await renderToReadableStream(
      <html lang="zh-CN">
        <head>
          <meta charSet="UTF-8" />
          <meta
            name="viewport"
            content="width=device-width, initial-scale=1.0, viewport-fit=cover"
          />
          <meta name="theme-color" content="#0c0c0f" />
          <title>{`${title} · 吃法`}</title>
          <ViteClient />
          <ReactRefresh />
          {script}
          <Link href="/src/server/style.css" rel="stylesheet" />
        </head>
        <body>
          <div id="app" />
        </body>
      </html>,
    ),
  );
}

function LoginScript() {
  return <Script src="/src/client/pages/login.tsx" />;
}

function RegisterScript() {
  return <Script src="/src/client/pages/register.tsx" />;
}

function ProfileScript() {
  return <Script src="/src/client/pages/profile.tsx" />;
}

function BuildsScript() {
  return <Script src="/src/client/pages/builds.tsx" />;
}

app.get("/", (c) => renderApp(c, "登录示例", <LoginScript />));
app.get("/login", (c) => renderApp(c, "登录示例", <LoginScript />));
app.get("/register", (c) => renderApp(c, "注册示例", <RegisterScript />));
app.get("/profile", (c) => renderApp(c, "个人示例", <ProfileScript />));
app.get("/builds", (c) => renderApp(c, "安装包", <BuildsScript />));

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
  if (error instanceof ApiError) {
    return c.json({ error: error.message, code: error.code }, error.status);
  }
  console.error(error);
  if (error instanceof AuthError) {
    return c.json({ error: error.message, code: error.code }, authErrorStatus(error.code));
  }
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "Internal server error", code: "internal-error" }, 500);
  }
  return c.text("Internal Server Error", 500);
});

export default app;

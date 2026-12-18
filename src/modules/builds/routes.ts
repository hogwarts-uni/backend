import { Hono, type Context, type MiddlewareHandler } from "hono";

import { ApiError } from "../../lib/api-error";
import { auth, type AppEnv } from "../../server/auth";
import type { BuildService } from "./service";

export interface BuildsRouterOptions {
  requireAuth?: MiddlewareHandler<AppEnv>;
}

export function createBuildsRouter(
  serviceFor: (c: Context<AppEnv>) => BuildService,
  options: BuildsRouterOptions = {},
): Hono<AppEnv> {
  const requireAuth = options.requireAuth ?? auth.require;
  const router = new Hono<AppEnv>();

  router.get("/builds", async (c) => {
    const builds = await serviceFor(c).listBuilds({
      origin: new URL(c.req.url).origin,
    });
    return c.json(builds);
  });

  router.get("/builds/content", async (c) => {
    const key = c.req.query("key");
    if (!key) {
      throw new ApiError(
        400,
        "invalid-request",
        "key query parameter is required",
      );
    }
    const stored = await serviceFor(c).getBuildContent(key);
    const headers = new Headers();
    headers.set("Content-Type", stored.contentType);
    headers.set("Content-Length", String(stored.size));
    headers.set(
      "Content-Disposition",
      `attachment; filename="${stored.name}"`,
    );
    headers.set("Cache-Control", "public, max-age=3600");
    if (stored.etag) {
      headers.set("ETag", stored.etag);
    }
    return new Response(stored.body, { status: 200, headers });
  });

  router.post("/builds/cleanup", requireAuth, async (c) => {
    const result = await serviceFor(c).cleanup();
    return c.json(result);
  });

  return router;
}

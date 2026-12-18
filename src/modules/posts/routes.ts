import { Hono, type Context, type MiddlewareHandler } from "hono";

import { ApiError } from "../../lib/api-error";
import { auth, type AppEnv } from "../../server/auth";
import type { PostService } from "./service";

export interface PostsRouterOptions {
  requireAuth?: MiddlewareHandler<AppEnv>;
}

function currentUser(c: Context<AppEnv>) {
  const user = c.get("user");
  if (!user) {
    throw new ApiError(401, "invalid-session", "Unauthorized");
  }
  return user;
}

export function createPostsRouter(
  serviceFor: (c: Context<AppEnv>) => PostService,
  options: PostsRouterOptions = {},
): Hono<AppEnv> {
  const requireAuth = options.requireAuth ?? auth.require;
  const router = new Hono<AppEnv>();

  router.post("/uploads/photos", requireAuth, async (c) => {
    const user = currentUser(c);
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    const uploaded = await serviceFor(c).uploadPhoto({
      ownerId: user.id,
      contentTypeHeader: c.req.header("content-type"),
      bytes,
    });
    return c.json(uploaded, 201);
  });

  router.post("/posts", requireAuth, async (c) => {
    const user = currentUser(c);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      throw new ApiError(
        400,
        "invalid-request",
        "Request body must be valid JSON",
      );
    }
    const post = await serviceFor(c).createPost({
      author: { id: user.id, email: user.email },
      input: body,
      origin: new URL(c.req.url).origin,
    });
    return c.json(post, 201);
  });

  router.get("/posts", requireAuth, async (c) => {
    const user = currentUser(c);
    const list = await serviceFor(c).listPosts({
      viewerId: user.id,
      limitRaw: c.req.query("limit"),
      cursorRaw: c.req.query("cursor"),
      mineRaw: c.req.query("mine"),
      teamRaw: c.req.query("team"),
      fromRaw: c.req.query("from"),
      toRaw: c.req.query("to"),
      origin: new URL(c.req.url).origin,
    });
    return c.json(list);
  });

  router.get("/posts/:postId", requireAuth, async (c) => {
    const user = currentUser(c);
    const post = await serviceFor(c).getPost({
      viewerId: user.id,
      postId: c.req.param("postId"),
      origin: new URL(c.req.url).origin,
    });
    return c.json(post);
  });

  router.put("/posts/:postId/like", requireAuth, async (c) => {
    const user = currentUser(c);
    const result = await serviceFor(c).setLike({
      postId: c.req.param("postId"),
      userId: user.id,
      liked: true,
    });
    return c.json(result);
  });

  router.delete("/posts/:postId/like", requireAuth, async (c) => {
    const user = currentUser(c);
    const result = await serviceFor(c).setLike({
      postId: c.req.param("postId"),
      userId: user.id,
      liked: false,
    });
    return c.json(result);
  });

  router.get("/photos/:photoId/content", requireAuth, async (c) => {
    const stored = await serviceFor(c).getPhotoContent(c.req.param("photoId"));
    const headers = new Headers();
    headers.set("Content-Type", stored.contentType);
    headers.set("Content-Length", String(stored.size));
    headers.set("Cache-Control", "private, max-age=3600");
    if (stored.etag) {
      headers.set("ETag", stored.etag);
    }
    return new Response(stored.body, { status: 200, headers });
  });

  return router;
}

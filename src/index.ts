import { Hono } from "hono";

type Bindings = {
  APP_ENV: string;
  // Add typed D1Database, R2Bucket, and DurableObjectNamespace bindings
  // when the resources are provisioned for each environment.
};

const app = new Hono<{ Bindings: Bindings }>();

app.get("/health", (c) => c.json({ status: "ok", environment: c.env.APP_ENV }));

app.get("/api/v1/me", (c) => {
  // TODO: integrate the existing auth module's verified identity middleware.
  // Do not return a hard-coded user or trust a user ID from query/body.
  return c.json({ code: "AUTH_NOT_CONFIGURED", message: "Auth middleware is not configured" }, 501);
});

export default app;

import { describe, expect, it } from "vitest";
import app from "../src/server/index";

const env = { APP_ENV: "test", AUTH_DB: {} as D1Database };

describe("CORS for local preview origins", () => {
  it("allows preflight requests from localhost origins", async () => {
    const origin = "http://localhost:12345";
    const response = await app.request(
      "/api/v1/auth/login",
      {
        method: "OPTIONS",
        headers: {
          Origin: origin,
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "authorization, content-type",
        },
      },
      env,
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe(origin);
    expect(response.headers.get("access-control-allow-methods")).toContain("POST");
    const allowHeaders = response.headers.get("access-control-allow-headers")?.toLowerCase() ?? "";
    expect(allowHeaders).toContain("authorization");
    expect(allowHeaders).toContain("content-type");
  });

  it("does not allow unknown origins", async () => {
    const response = await app.request(
      "/api/v1/auth/login",
      {
        method: "OPTIONS",
        headers: {
          Origin: "https://evil.example",
          "Access-Control-Request-Method": "POST",
        },
      },
      env,
    );

    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

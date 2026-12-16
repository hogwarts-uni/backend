import { describe, expect, it } from "vitest";
import app from "../src/server/index";

describe("GET /health", () => {
  it("returns a healthy response", async () => {
    const response = await app.request("/health", {}, { APP_ENV: "test", AUTH_DB: {} as D1Database });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ok", environment: "test" });
  });
});

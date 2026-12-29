import { expect, test } from "@playwright/test";

test("Next mounts the Hono health and OpenAPI endpoints", async ({
  request,
}) => {
  const live = await request.get("/api/v1/health/live");
  expect(live.ok()).toBe(true);
  expect(await live.json()).toEqual({ status: "live" });
  expect(live.headers()["x-request-id"]).toBeTruthy();
  const document = await request.get("/api/v1/openapi.json");
  expect(document.ok()).toBe(true);
  expect(await document.json()).toHaveProperty("paths./api/v1/setup");
  expect((await request.get("/api/v1/plans")).status()).toBe(404);
});

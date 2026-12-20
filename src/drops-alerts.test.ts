import test from "node:test";
import assert from "node:assert/strict";
import { DropsAlertsError, fetchDropsAlertsBadges } from "./drops-alerts.js";
import type { DropsAlertsBadgesResponse } from "./types.js";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  if (!headers.has("content-type")) headers.set("content-type", "application/json");
  return new Response(JSON.stringify(body), { ...init, headers });
}

const cached: DropsAlertsBadgesResponse = {
  badges: [{ setId: "cached-badge", versionId: "1" }],
  refreshedAt: "2026-12-10T00:00:00Z",
};

test("fetches the public badges route and parses the payload", async () => {
  const seenUrls: string[] = [];
  const seenHeaders: Headers[] = [];
  const result = await fetchDropsAlertsBadges({
    fetchImpl: async (input, init) => {
      seenUrls.push(String(input));
      seenHeaders.push(new Headers(init?.headers));
      return jsonResponse(
        {
          badges: [{ setId: "event-badge", versionId: "1" }],
          refreshedAt: "2026-12-10T00:00:00Z",
          rateLimit: { limit: 1, remaining: 0, resetAt: "2026-12-10T00:15:00Z" },
        },
        { headers: { etag: "\"v1\"" } },
      );
    },
  });
  assert.equal(seenUrls[0], "https://dropsalerts.com/api/twitch/badges");
  assert.equal(seenHeaders[0]?.get("accept"), "application/json");
  assert.equal(result.badges.length, 1);
  assert.equal(result.refreshedAt, "2026-12-10T00:00:00Z");
  assert.equal(result.etag, "\"v1\"");
  assert.equal(result.notModified, false);
  assert.equal(result.rateLimit?.remaining, 0);
});

test("sends API key and conditional ETag headers when supplied", async () => {
  const seenHeaders: Headers[] = [];
  await fetchDropsAlertsBadges({
    fetchImpl: async (_input, init) => {
      seenHeaders.push(new Headers(init?.headers));
      return jsonResponse({ badges: [], refreshedAt: null });
    },
    apiKey: "key-123",
    etag: "\"etag-1\"",
  });
  assert.equal(seenHeaders[0]?.get("x-api-key"), "key-123");
  assert.equal(seenHeaders[0]?.get("if-none-match"), "\"etag-1\"");
});

test("reuses cached payload on HTTP 304 Not Modified", async () => {
  const result = await fetchDropsAlertsBadges({
    fetchImpl: async () => new Response(null, { status: 304, headers: { etag: "\"v2\"" } }),
    etag: "\"v1\"",
    cached,
  });
  assert.equal(result.notModified, true);
  assert.equal(result.etag, "\"v2\"");
  assert.equal(result.badges.length, 1);
  assert.equal(result.refreshedAt, cached.refreshedAt);
});

test("rejects HTTP 304 without a cached payload", async () => {
  await assert.rejects(
    fetchDropsAlertsBadges({ fetchImpl: async () => new Response(null, { status: 304 }) }),
    (error: unknown) => error instanceof DropsAlertsError && error.status === 304,
  );
});

test("reports HTTP 429 rate limits with Retry-After", async () => {
  await assert.rejects(
    fetchDropsAlertsBadges({
      fetchImpl: async () => jsonResponse(
        { code: "RATE_LIMITED", message: "slow down" },
        { status: 429, headers: { "retry-after": "900" } },
      ),
    }),
    (error: unknown) =>
      error instanceof DropsAlertsError &&
      error.status === 429 &&
      error.code === "RATE_LIMITED" &&
      error.retryAfter === "900",
  );
});

test("detects rate limits reported inside an HTTP 200 payload", async () => {
  await assert.rejects(
    fetchDropsAlertsBadges({
      fetchImpl: async () => jsonResponse({
        code: "RATE_LIMITED",
        message: "Anonymous callers may request this route once every 15 minutes.",
      }),
    }),
    (error: unknown) =>
      error instanceof DropsAlertsError && error.code === "RATE_LIMITED" && error.status === 429,
  );
});

test("surfaces other non-OK HTTP responses", async () => {
  await assert.rejects(
    fetchDropsAlertsBadges({
      fetchImpl: async () => jsonResponse({ code: "SERVER_ERROR" }, { status: 503, headers: { "retry-after": "60" } }),
    }),
    (error: unknown) =>
      error instanceof DropsAlertsError && error.status === 503 && error.retryAfter === "60",
  );
});

test("rejects empty, invalid, non-object and shape-invalid successful responses", async () => {
  const bodies: Array<() => Response> = [
    () => new Response("", { status: 200 }),
    () => new Response("{not json", { status: 200 }),
    () => jsonResponse([]),
    () => jsonResponse({ refreshedAt: "2026-12-10T00:00:00Z" }),
    () => jsonResponse({ badges: "nope" }),
  ];
  for (const build of bodies) {
    await assert.rejects(
      fetchDropsAlertsBadges({ fetchImpl: async () => build() }),
      (error: unknown) => error instanceof DropsAlertsError,
    );
  }
});

test("wraps network failures in a contextual error", async () => {
  await assert.rejects(
    fetchDropsAlertsBadges({
      fetchImpl: async () => {
        throw new Error("socket closed");
      },
    }),
    (error: unknown) => error instanceof DropsAlertsError && error.message.includes("socket closed"),
  );
});

test("redacts the Drops Alerts API key from error messages", async () => {
  await assert.rejects(
    fetchDropsAlertsBadges({
      apiKey: "super-secret-drops-key",
      fetchImpl: async () => {
        throw new Error("proxy rejected request with header super-secret-drops-key");
      },
    }),
    (error: unknown) =>
      error instanceof DropsAlertsError &&
      error.message.includes("[REDACTED]") &&
      !error.message.includes("super-secret-drops-key"),
  );
});

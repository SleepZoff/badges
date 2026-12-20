import test from "node:test";
import assert from "node:assert/strict";
import { TwitchApiError, TwitchClient } from "./twitch.js";

const tokenBody = {
  access_token: "token-1",
  expires_in: 3600,
  token_type: "bearer",
};

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function clientWith(fetchImpl: typeof fetch, now: () => number = () => 1_000_000): TwitchClient {
  return new TwitchClient("client-id", "client-secret", { fetchImpl, now });
}

test("requests an app token once and reuses it while valid", async () => {
  let tokenRequests = 0;
  let badgeRequests = 0;
  const client = clientWith(async (input) => {
    const url = String(input);
    if (url.includes("oauth2/token")) {
      tokenRequests += 1;
      return json(tokenBody);
    }
    if (url.includes("chat/badges/global")) {
      badgeRequests += 1;
      return json({ data: [{ set_id: "set-1", versions: [] }] });
    }
    throw new Error(`Unexpected URL ${url}`);
  });

  const first = await client.getGlobalBadges();
  const second = await client.getGlobalBadges();
  assert.equal(first.length, 1);
  assert.equal(second.length, 1);
  assert.equal(tokenRequests, 1);
  assert.equal(badgeRequests, 2);
});

test("refreshes the app token once after a Helix 401 response", async () => {
  let tokenRequests = 0;
  const seenAuth: Array<string | null> = [];
  const client = clientWith(async (input, init) => {
    const url = String(input);
    if (url.includes("oauth2/token")) {
      tokenRequests += 1;
      return json({ ...tokenBody, access_token: `token-${tokenRequests}` });
    }
    const headers = new Headers(init?.headers);
    seenAuth.push(headers.get("authorization"));
    if (seenAuth.length === 1) {
      return json({ error: "Unauthorized" }, 401);
    }
    return json({ data: [{ set_id: "set-1", versions: [] }] });
  });

  const sets = await client.getGlobalBadges();
  assert.equal(sets.length, 1);
  assert.deepEqual(seenAuth, ["Bearer token-1", "Bearer token-2"]);
  assert.equal(tokenRequests, 2);
});

test("gives up with a 401 error when the refreshed token is also rejected", async () => {
  let tokenRequests = 0;
  const client = clientWith(async (input) => {
    const url = String(input);
    if (url.includes("oauth2/token")) {
      tokenRequests += 1;
      return json({ ...tokenBody, access_token: `token-${tokenRequests}` });
    }
    return json({ error: "Unauthorized" }, 401);
  });

  await assert.rejects(
    client.getGlobalBadges(),
    (error: unknown) => error instanceof TwitchApiError && error.status === 401,
  );
  assert.equal(tokenRequests, 2);
});

test("surfaces Twitch 429 rate limits with Retry-After", async () => {
  const client = clientWith(async (input) => {
    const url = String(input);
    if (url.includes("oauth2/token")) return json(tokenBody);
    return json({ error: "Too Many Requests" }, 429, { "retry-after": "42" });
  });

  await assert.rejects(
    client.getGlobalBadges(),
    (error: unknown) =>
      error instanceof TwitchApiError &&
      error.status === 429 &&
      error.retryAfter === "42" &&
      error.path === "chat/badges/global",
  );
});

test("rejects malformed JSON, empty responses and missing data arrays", async () => {
  const bodies: Array<() => Response> = [
    () => new Response("{bad", { status: 200 }),
    () => new Response("", { status: 200 }),
    () => json({}),
    () => json({ data: "nope" }),
  ];
  for (const build of bodies) {
    const client = clientWith(async (input) => {
      if (String(input).includes("oauth2/token")) return json(tokenBody);
      return build();
    });
    await assert.rejects(
      client.getGlobalBadges(),
      (error: unknown) => error instanceof TwitchApiError && error.path === "chat/badges/global",
    );
  }
});

test("rejects malformed OAuth token responses", async () => {
  const bodies = [
    { access_token: "", expires_in: 3600 },
    { access_token: "token", expires_in: 0 },
    { access_token: "token" },
  ];
  for (const body of bodies) {
    const client = clientWith(async () => json(body));
    await assert.rejects(
      client.getGlobalBadges(),
      (error: unknown) => error instanceof TwitchApiError && error.path === "oauth2/token",
    );
  }
});

test("rejects malformed global badge sets", async () => {
  const client = clientWith(async (input) => {
    const url = String(input);
    if (url.includes("oauth2/token")) return json(tokenBody);
    return json({ data: [{ set_id: "", versions: [] }] });
  });
  await assert.rejects(
    client.getGlobalBadges(),
    (error: unknown) => error instanceof TwitchApiError && error.path === "chat/badges/global",
  );
});

test("chunks live stream queries into groups of at most 100 logins", async () => {
  const calls: string[][] = [];
  const client = clientWith(async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/oauth2/token")) return json(tokenBody);
    const logins = url.searchParams.getAll("user_login");
    calls.push(logins);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer token-1");
    return json({ data: [] });
  });

  const logins = Array.from({ length: 150 }, (_, index) => `Channel${index}`);
  await client.getLiveStreams([...logins, "channel0", "  "]);

  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.length, 100);
  assert.equal(calls[1]?.length, 50);
  assert.equal(calls[0]?.[0], "channel0");
  assert.equal(new Set(calls.flat()).size, 150);
});

test("validates both Twitch credentials and wraps network failures", async () => {
  assert.throws(() => new TwitchClient("", "secret"), /TWITCH_CLIENT_ID/);

  const client = clientWith(async () => {
    throw new Error("network down");
  });
  await assert.rejects(
    client.getGlobalBadges(),
    (error: unknown) => error instanceof TwitchApiError && error.message.includes("network down"),
  );
});

test("redacts the client secret and app access token from error messages", async () => {
  const secretClient = clientWith(async () => {
    throw new Error("failed with client-secret in the details");
  });
  await assert.rejects(
    secretClient.getGlobalBadges(),
    (error: unknown) =>
      error instanceof TwitchApiError &&
      error.message.includes("[REDACTED]") &&
      !error.message.includes("client-secret"),
  );

  const tokenClient = clientWith(async (input) => {
    const url = String(input);
    if (url.includes("oauth2/token")) return json(tokenBody);
    throw new Error("request failed while using token-1");
  });
  await assert.rejects(
    tokenClient.getGlobalBadges(),
    (error: unknown) =>
      error instanceof TwitchApiError &&
      error.message.includes("[REDACTED]") &&
      !error.message.includes("token-1"),
  );
});

test("adds credential setup hints for OAuth and Helix authorization failures", async () => {
  const badCredentials = clientWith(async () => json({ message: "invalid client" }, 400));
  await assert.rejects(
    badCredentials.getGlobalBadges(),
    (error: unknown) =>
      error instanceof TwitchApiError &&
      error.status === 400 &&
      error.message.includes("TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET"),
  );

  const forbidden = clientWith(async (input) => {
    if (String(input).includes("oauth2/token")) return json(tokenBody);
    return json({ message: "forbidden" }, 403);
  });
  await assert.rejects(
    forbidden.getGlobalBadges(),
    (error: unknown) =>
      error instanceof TwitchApiError &&
      error.status === 403 &&
      error.message.includes("belong to the same Twitch application"),
  );
});

import type { DropsAlertsBadgesResponse } from "./types.js";

const BADGES_URL = "https://dropsalerts.com/api/twitch/badges";

export async function fetchDropsAlertsBadges(): Promise<DropsAlertsBadgesResponse> {
  const headers = new Headers({ Accept: "application/json" });
  const apiKey = process.env.DROPS_ALERTS_API_KEY;
  if (apiKey) headers.set("X-API-Key", apiKey);

  const response = await fetch(BADGES_URL, {
    headers,
    signal: AbortSignal.timeout(20_000),
  });

  if (response.status === 429) {
    const retryAfter = response.headers.get("Retry-After");
    throw new Error(`Drops Alerts rate limit reached. Retry after ${retryAfter ?? "the published reset window"}.`);
  }
  if (!response.ok) {
    throw new Error(`Drops Alerts API failed: HTTP ${response.status}`);
  }

  const payload = (await response.json()) as DropsAlertsBadgesResponse;
  if (!Array.isArray(payload.badges)) {
    throw new Error("Drops Alerts response did not contain a badges array.");
  }

  return payload;
}

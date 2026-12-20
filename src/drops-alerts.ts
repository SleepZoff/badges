import type {
  DropsAlertsBadgesResponse,
  DropsAlertsFetchOptions,
  DropsAlertsFetchResult,
} from "./types.js";

export const DROPS_ALERTS_BADGES_URL = "https://dropsalerts.com/api/twitch/badges";

export class DropsAlertsError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly code: string | null = null,
    readonly retryAfter: string | null = null,
  ) {
    super(message);
    this.name = "DropsAlertsError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalRateLimit(value: unknown): DropsAlertsBadgesResponse["rateLimit"] | undefined {
  if (!isRecord(value)) return undefined;
  const rateLimit: NonNullable<DropsAlertsBadgesResponse["rateLimit"]> = {};
  if (typeof value.limit === "number" && Number.isFinite(value.limit)) rateLimit.limit = value.limit;
  if (typeof value.remaining === "number" && Number.isFinite(value.remaining)) {
    rateLimit.remaining = value.remaining;
  }
  if (typeof value.resetAt === "string") rateLimit.resetAt = value.resetAt;
  return rateLimit;
}

function errorCode(payload: unknown): string | null {
  return isRecord(payload) && typeof payload.code === "string" ? payload.code : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Performs one documented GET against the public Drops Alerts badges route.
 * It never retries automatically: rate limits are surfaced to the caller.
 */
export async function fetchDropsAlertsBadges(
  options: DropsAlertsFetchOptions = {},
): Promise<DropsAlertsFetchResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers = new Headers({ Accept: "application/json" });
  const apiKey = options.apiKey ?? process.env.DROPS_ALERTS_API_KEY;
  if (apiKey) headers.set("X-API-Key", apiKey);
  if (options.etag) headers.set("If-None-Match", options.etag);
  const redact = (message: string): string =>
    apiKey ? message.split(apiKey).join("[REDACTED]") : message;

  let response: Response;
  try {
    response = await fetchImpl(options.url ?? DROPS_ALERTS_BADGES_URL, {
      headers,
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    throw new DropsAlertsError(`Drops Alerts request failed: ${redact(errorMessage(error))}`);
  }

  const retryAfter = response.headers.get("retry-after");
  const responseEtag = response.headers.get("etag");

  if (response.status === 304) {
    if (!options.cached) {
      throw new DropsAlertsError(
        "Drops Alerts returned HTTP 304 but no cached response is available.",
        304,
        null,
        retryAfter,
      );
    }
    return {
      ...options.cached,
      etag: responseEtag ?? options.etag ?? null,
      notModified: true,
    };
  }

  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    throw new DropsAlertsError(
      `Could not read Drops Alerts response: ${redact(errorMessage(error))}`,
      response.status,
    );
  }

  let payload: unknown = null;
  let parsed = false;
  if (text.trim()) {
    try {
      payload = JSON.parse(text) as unknown;
      parsed = true;
    } catch {
      if (response.ok) {
        throw new DropsAlertsError("Drops Alerts returned invalid JSON.", response.status);
      }
    }
  }

  const code = errorCode(payload);
  const rateLimited =
    response.status === 429 ||
    code === "RATE_LIMITED" ||
    code === "INVALID_API_KEY_RATE_LIMITED";

  if (rateLimited) {
    const details = code ? ` (${code})` : "";
    throw new DropsAlertsError(
      `Drops Alerts rate limit reached${details}. Retry after ${retryAfter ?? "the published reset window"}.`,
      429,
      code,
      retryAfter,
    );
  }

  if (!response.ok) {
    const details = code ? ` (${code})` : "";
    const retry = retryAfter ? ` Retry after ${retryAfter}.` : "";
    throw new DropsAlertsError(
      `Drops Alerts API failed: HTTP ${response.status}${details}.${retry}`,
      response.status,
      code,
      retryAfter,
    );
  }

  if (!text.trim()) {
    throw new DropsAlertsError("Drops Alerts returned an empty response.", response.status);
  }
  if (!parsed || !isRecord(payload)) {
    throw new DropsAlertsError("Drops Alerts returned a non-object JSON response.", response.status);
  }
  if (!Array.isArray(payload.badges)) {
    throw new DropsAlertsError(
      "Drops Alerts response did not contain a badges array.",
      response.status,
      code,
    );
  }

  const result: DropsAlertsFetchResult = {
    badges: payload.badges,
    refreshedAt: typeof payload.refreshedAt === "string" ? payload.refreshedAt : null,
    etag: responseEtag,
    notModified: false,
  };
  const rateLimit = optionalRateLimit(payload.rateLimit);
  if (rateLimit) result.rateLimit = rateLimit;
  return result;
}

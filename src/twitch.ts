import type { TwitchBadgeSet, TwitchStream } from "./types.js";

const API_BASE = "https://api.twitch.tv/helix";
const TOKEN_URL = "https://id.twitch.tv/oauth2/token";

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

export interface TwitchClientOptions {
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export class TwitchApiError extends Error {
  constructor(
    message: string,
    readonly status: number | null = null,
    readonly retryAfter: string | null = null,
    readonly path: string | null = null,
  ) {
    super(message);
    this.name = "TwitchApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isTwitchBadgeSet(value: unknown): value is TwitchBadgeSet {
  return (
    isRecord(value) &&
    typeof value.set_id === "string" &&
    value.set_id.trim().length > 0 &&
    Array.isArray(value.versions)
  );
}

function validTokenResponse(value: unknown): value is TokenResponse {
  return (
    isRecord(value) &&
    typeof value.access_token === "string" &&
    value.access_token.trim().length > 0 &&
    typeof value.expires_in === "number" &&
    Number.isFinite(value.expires_in) &&
    value.expires_in > 0
  );
}

export class TwitchClient {
  private token: string | null = null;
  private tokenExpiresAt = 0;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    options: TwitchClientOptions = {},
  ) {
    if (!clientId || !clientSecret) {
      throw new Error("Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in .env.");
    }
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
  }

  private redact(message: string): string {
    let sanitized = message;
    for (const secret of [this.clientSecret, this.token]) {
      if (typeof secret === "string" && secret.length > 0) {
        sanitized = sanitized.split(secret).join("[REDACTED]");
      }
    }
    return sanitized;
  }

  private async readJson(response: Response, label: string, path: string): Promise<unknown> {
    let text: string;
    try {
      text = await response.text();
    } catch (error) {
      throw new TwitchApiError(
        `Could not read ${label} response: ${this.redact(errorMessage(error))}`,
        response.status,
        null,
        path,
      );
    }
    if (!text.trim()) {
      throw new TwitchApiError(`${label} returned an empty response.`, response.status, null, path);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new TwitchApiError(`${label} returned invalid JSON.`, response.status, null, path);
    }
  }

  private async getToken(): Promise<string> {
    if (this.token && this.now() < this.tokenExpiresAt - 60_000) {
      return this.token;
    }

    this.token = null;
    this.tokenExpiresAt = 0;

    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      grant_type: "client_credentials",
    });

    let response: Response;
    try {
      response = await this.fetchImpl(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      throw new TwitchApiError(`Twitch OAuth request failed: ${this.redact(errorMessage(error))}`);
    }

    if (!response.ok) {
      const retryAfter = response.headers.get("retry-after");
      const retry = response.status === 429
        ? ` Retry after ${retryAfter ?? "the window published by Twitch"}.`
        : "";
      const hint = response.status === 400 || response.status === 401 || response.status === 403
        ? " Check that TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET are correct and active in the Twitch Developer Console."
        : "";
      throw new TwitchApiError(
        `Twitch OAuth failed: HTTP ${response.status}.${hint}${retry}`,
        response.status,
        retryAfter,
        "oauth2/token",
      );
    }

    const payload = await this.readJson(response, "Twitch OAuth token endpoint", "oauth2/token");
    if (!validTokenResponse(payload)) {
      throw new TwitchApiError(
        "Twitch OAuth response did not contain a valid access_token and expires_in.",
        response.status,
        null,
        "oauth2/token",
      );
    }

    this.token = payload.access_token;
    this.tokenExpiresAt = this.now() + payload.expires_in * 1000;
    return this.token;
  }

  private async get<T>(path: string, params?: URLSearchParams): Promise<T[]> {
    const url = new URL(`${API_BASE}/${path}`);
    if (params) url.search = params.toString();

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const token = await this.getToken();

      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          headers: {
            "Client-Id": this.clientId,
            Authorization: `Bearer ${token}`,
          },
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        throw new TwitchApiError(
          `Twitch Helix ${path} request failed: ${this.redact(errorMessage(error))}`,
          null,
          null,
          path,
        );
      }

      if (response.status === 401) {
        this.token = null;
        this.tokenExpiresAt = 0;
        if (attempt === 0) continue;
        throw new TwitchApiError(
          "Twitch rejected the app access token after a refresh attempt.",
          401,
          null,
          path,
        );
      }

      const retryAfter = response.headers.get("retry-after");
      if (response.status === 429) {
        throw new TwitchApiError(
          `Twitch Helix ${path} rate limit reached. Retry after ${retryAfter ?? "the reset window published by Twitch"}.`,
          429,
          retryAfter,
          path,
        );
      }
      if (!response.ok) {
        const hint = response.status === 403
          ? " Check that TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET belong to the same Twitch application."
          : "";
        throw new TwitchApiError(
          `Twitch Helix ${path} failed: HTTP ${response.status}.${hint}`,
          response.status,
          retryAfter,
          path,
        );
      }

      const payload = await this.readJson(response, `Twitch Helix ${path}`, path);
      if (!isRecord(payload) || !Array.isArray(payload.data)) {
        throw new TwitchApiError(
          `Twitch Helix ${path} response did not contain a data array.`,
          response.status,
          null,
          path,
        );
      }
      return payload.data as T[];
    }

    throw new TwitchApiError("Twitch Helix request failed after retrying authorization.", 401, null, path);
  }

  async getGlobalBadges(): Promise<TwitchBadgeSet[]> {
    const sets = await this.get<unknown>("chat/badges/global");
    if (!sets.every(isTwitchBadgeSet)) {
      throw new TwitchApiError(
        "Twitch Helix chat/badges/global returned a malformed badge set.",
        null,
        null,
        "chat/badges/global",
      );
    }
    return sets;
  }

  async getLiveStreams(logins: string[]): Promise<TwitchStream[]> {
    const unique = [...new Set(logins.map((login) => login.trim().toLowerCase()).filter(Boolean))];
    const results: TwitchStream[] = [];

    for (let offset = 0; offset < unique.length; offset += 100) {
      const params = new URLSearchParams();
      for (const login of unique.slice(offset, offset + 100)) {
        params.append("user_login", login);
      }
      results.push(...await this.get<TwitchStream>("streams", params));
    }

    return results;
  }
}

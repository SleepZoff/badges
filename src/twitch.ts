import type { TwitchBadgeSet, TwitchStream } from "./types.js";

const API_BASE = "https://api.twitch.tv/helix";
const TOKEN_URL = "https://id.twitch.tv/oauth2/token";

interface TokenResponse {
  access_token: string;
  expires_in: number;
  token_type: string;
}

interface HelixResponse<T> {
  data: T[];
}

export class TwitchClient {
  private token: string | null = null;
  private tokenExpiresAt = 0;

  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
  ) {
    if (!clientId || !clientSecret) {
      throw new Error("Set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in .env.");
    }
  }

  private async getToken(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) {
      return this.token;
    }

    const body = new URLSearchParams({
      client_id: this.clientId,
      client_secret: this.clientSecret,
      grant_type: "client_credentials",
    });

    const response = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(15_000),
    });

    if (!response.ok) {
      throw new Error(`Twitch OAuth failed: HTTP ${response.status}`);
    }

    const token = (await response.json()) as TokenResponse;
    this.token = token.access_token;
    this.tokenExpiresAt = Date.now() + token.expires_in * 1000;
    return this.token;
  }

  private async get<T>(path: string, params?: URLSearchParams): Promise<T[]> {
    const token = await this.getToken();
    const url = new URL(`${API_BASE}/${path}`);
    if (params) url.search = params.toString();

    const response = await fetch(url, {
      headers: {
        "Client-Id": this.clientId,
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (response.status === 401) {
      this.token = null;
      throw new Error("Twitch rejected the app token. Run the command again to retry.");
    }
    if (!response.ok) {
      throw new Error(`Twitch Helix ${path} failed: HTTP ${response.status}`);
    }

    const payload = (await response.json()) as HelixResponse<T>;
    return payload.data;
  }

  getGlobalBadges(): Promise<TwitchBadgeSet[]> {
    return this.get<TwitchBadgeSet>("chat/badges/global");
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

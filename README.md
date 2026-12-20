# Twitch Badges Tracker

A Windows 11 / Node.js read-only prototype for discovering **candidate** free global Twitch chat badge campaigns.

This first implementation does not fulfill the final browserless watch-time goal. Twitch's documented Helix endpoints expose global badge definitions and current live streams, but not viewer watch progress, campaign eligibility, or a method to accrue watch time without using a supported viewing client.

## Requirements

- Windows 11
- Node.js 22+
- A Twitch developer application (Client ID and Client Secret)

## Setup

1. Register an application in the [Twitch Developer Console](https://dev.twitch.tv/console/apps).
2. Copy `.env.example` to `.env`.
3. Fill in `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`.
4. Install dependencies and run:

```powershell
npm install
npm run typecheck
npm test
npm run sync
```

The app uses Twitch's Client Credentials Grant for public Helix reads. It does not request user OAuth scopes or store a user access token.

## Data sources

- Twitch Helix `GET /helix/chat/badges/global`: authoritative current global badge definitions.
- Twitch Helix `GET /helix/streams`: live state for known channel logins.
- Drops Alerts `GET https://dropsalerts.com/api/twitch/badges`: third-party campaign metadata. Its public documentation currently describes anonymous access at one request every 15 minutes per route, and a higher limit with a free API key supplied as `DROPS_ALERTS_API_KEY`. These limits may change, so check the provider documentation before relying on them.

The Drops Alerts API documentation explicitly describes its public routes and rate limits. Its campaign metadata remains third-party evidence; this app never presents it as Twitch-confirmed eligibility or progress. The adapter makes at most one request per manual `sync` run and does not poll in the background or automatically retry rate limits. It supports `ETag` / `304 Not Modified` via `data/drops-alerts-cache.json`.

## Output

Each run atomically writes `data/latest-snapshot.json` with:
- overall `dataFreshness` (`current`, `partial`, `stale` or `unavailable`) and per-source `status`, `observedAt`, `refreshedAt` and `error`;
- current Twitch global badge definitions;
- candidate campaign metadata matched only by exact `setId + versionId`;
- campaign dates and requirements when present, plus channel-list completeness;
- live-state checks for known channel logins, or `null` when Helix live data is unavailable;
- provenance, confidence and uncertainty notes.

If Drops Alerts is unavailable, the run does not crash: it reports the error and either marks campaign data `unavailable` or reuses the previous snapshot as explicitly `stale` copied data (live status reset to unknown). If only Helix badges or live streams are unavailable, the snapshot is `partial` and affected conclusions remain `unknown`.

Unknown or incomplete fields remain unknown. A campaign candidate is not proof that the user's account is eligible.

## Explicit non-goals

- No viewer simulation or viewbotting.
- No fake watch-time or campaign-progress signals.
- No private GraphQL or undocumented Twitch endpoints.
- No hidden playback, browser automation, CAPTCHA bypass, or auto-claim.
- No automatic claim/equip, user OAuth, or storage of user tokens.

The final browserless watch-time acquisition requirement remains unresolved and is not represented as implemented.

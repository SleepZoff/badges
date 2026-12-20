# Twitch Badges Tracker

A Windows 11 / Node.js read-only prototype for discovering **candidate** free global Twitch chat badge campaigns.

This first implementation does not fulfill the final browserless watch-time goal. Twitch's documented Helix endpoints expose global badge definitions and current live streams, but not viewer watch progress, campaign eligibility, or a method to accrue watch time without using a supported viewing client.

## Requirements

- Windows 11
- Node.js 22+ (`node --version`)
- A Twitch developer application (Client ID and Client Secret)

## Setup for the first real run

1. Register an application in the [Twitch Developer Console](https://dev.twitch.tv/console/apps). The application type can be `Public` or `Confidential`; only its Client ID and Client Secret are used.
2. Open PowerShell in the repository folder.
3. Create your local `.env` file and fill in the values:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set these variables in `.env`:

```dotenv
TWITCH_CLIENT_ID=your_client_id
TWITCH_CLIENT_SECRET=your_client_secret
# Optional; improves the public Drops Alerts rate limit:
DROPS_ALERTS_API_KEY=
```

4. Install dependencies, run the checks, then run the first sync:

```powershell
npm install
npm run typecheck
npm test
npm run sync
```

`npm run sync` loads `.env` automatically via Node's `--env-file-if-exists=.env`. Run it from the repository root so the snapshot is written to `data/latest-snapshot.json`.

The app uses Twitch's Client Credentials Grant for public Helix reads. It does not request user OAuth scopes, store a user access token, or keep the app access token after the process exits.

## Secrets and local files

- `.env` and `.env.*` (other than `.env.example`) are gitignored. Never commit them.
- `data/` is gitignored; it holds `latest-snapshot.json`, the optional Drops Alerts ETag cache, and nothing that should be shared as source code.
- The Twitch app token is kept only in memory during the run.
- Client secrets, access tokens and `DROPS_ALERTS_API_KEY` are redacted from error messages; snapshots and console output contain source data and status errors, not credentials.
- Do not paste `.env` contents, tokens or full verbose network logs into issues or chat.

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
- per-badge `candidateKind` (`direct-watch`, `evolution`, `collection` or `unknown`), preserved `evolvesFrom`, `collection` and `repeat` metadata, and concrete `caveats` about ambiguities or contradictions (for example an evolution badge marked `watchTimeOnly=true`, an incomplete channel list, or a description that contradicts `requiredMinutes`);
- `campaignGroups`, grouping badge records by non-null `campaignId` while every badge record and its individual conditions remain in `campaigns`;
- campaign dates and requirements when present, plus channel-list completeness;
- live-state checks for known channel logins, or `null` when Helix live data is unavailable;
- provenance, confidence and uncertainty notes.

If Drops Alerts is unavailable, the run does not crash: it reports the error and either marks campaign data `unavailable` or reuses the previous snapshot as explicitly `stale` copied data (live status reset to unknown). If only Helix badges or live streams are unavailable, the snapshot is `partial` and affected conclusions remain `unknown`.

Unknown or incomplete fields remain unknown. A campaign candidate is not proof that the user's account is eligible.

## Troubleshooting

- **`Twitch credentials are not configured`**: create `.env` from `.env.example` and fill in `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`.
- **`Twitch OAuth failed: HTTP 400/401/403`**: check that both values come from the same active application in the Twitch Developer Console and have no extra quotes or spaces. Regenerate the Client Secret if needed.
- **`Twitch OAuth failed: HTTP 429` or a Helix `rate limit reached` message**: wait for the window given in the message, then run `npm run sync` again manually. The app does not auto-retry.
- **`Drops Alerts rate limit reached`**: anonymous access is limited (currently once per 15 minutes per route). Wait for the stated window or set the optional `DROPS_ALERTS_API_KEY`. The run still writes a snapshot with stale data if a previous snapshot exists.
- **`dataFreshness` is `partial` or `stale`**: inspect `sources` in `data/latest-snapshot.json`; the error field explains which source failed. Re-run later to refresh.
- **Snapshot written to an unexpected place**: run `npm run sync` from the repository root.

## Explicit non-goals

- No viewer simulation or viewbotting.
- No fake watch-time or campaign-progress signals.
- No private GraphQL or undocumented Twitch endpoints.
- No hidden playback, browser automation, CAPTCHA bypass, or auto-claim.
- No automatic claim/equip, user OAuth, or storage of user tokens.

The final browserless watch-time acquisition requirement remains unresolved and is not represented as implemented.

import { join } from "node:path";
import { fetchDropsAlertsBadges } from "./drops-alerts.js";
import { runSync } from "./sync.js";
import { TwitchClient } from "./twitch.js";

async function main(): Promise<void> {
  const command = process.argv[2] ?? "help";
  if (command !== "sync") {
    console.log("Twitch Badges Tracker — read-only discovery prototype");
    console.log("Commands:");
    console.log("  npm run sync    Fetch current global badge definitions, campaign candidates and live-channel checks");
    console.log("No viewer simulation, watch-time modification or reward claiming is implemented.");
    return;
  }

  const clientId = process.env.TWITCH_CLIENT_ID?.trim();
  const clientSecret = process.env.TWITCH_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    const missing = [
      !clientId ? "TWITCH_CLIENT_ID" : null,
      !clientSecret ? "TWITCH_CLIENT_SECRET" : null,
    ].filter((name): name is string => name !== null);
    throw new Error(
      `Twitch credentials are not configured (${missing.join(", ")}). ` +
        "Create .env from .env.example (Copy-Item .env.example .env), fill in the Twitch Developer Console values, " +
        "then run npm run sync again. See README.md for details.",
    );
  }

  console.log("Fetching Twitch global chat badge definitions and Drops Alerts badges...");
  const twitch = new TwitchClient(clientId, clientSecret);
  const dataDir = join(process.cwd(), "data");
  const redactSecrets = [clientSecret, process.env.DROPS_ALERTS_API_KEY].filter(
    (value): value is string => typeof value === "string" && value.length > 0,
  );
  const snapshot = await runSync(
    {
      twitch,
      fetchDropsBadges: (request) => fetchDropsAlertsBadges(request ?? {}),
    },
    { dataDir, redactSecrets },
  );

  const active = snapshot.campaigns.filter((candidate) => candidate.status === "active");
  console.log(
    `Saved ${snapshot.campaigns.length} campaign candidate records (${snapshot.campaignGroups.length} distinct campaigns with an ID; ${active.length} records currently within listed dates).`,
  );
  console.log(`Data freshness: ${snapshot.dataFreshness}.`);
  console.log(
    `Twitch global badge sets: ${snapshot.twitchGlobalBadgeSets.length}; ` +
      `live channels found by Helix: ${snapshot.liveStreams.length}.`,
  );
  for (const [name, state] of Object.entries(snapshot.sources)) {
    console.log(`  ${name}: ${state.status}${state.error ? ` (${state.error})` : ""}`);
  }
  console.log(`Snapshot: ${join(dataDir, "latest-snapshot.json")}`);
  console.log("Reminder: candidate metadata is not proof of account eligibility or watch progress.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

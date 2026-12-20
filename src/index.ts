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

  const clientId = process.env.TWITCH_CLIENT_ID;
  const clientSecret = process.env.TWITCH_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Copy .env.example to .env and set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET.");
  }

  console.log("Fetching Twitch global chat badge definitions and Drops Alerts badges...");
  const twitch = new TwitchClient(clientId, clientSecret);
  const dataDir = join(process.cwd(), "data");
  const snapshot = await runSync(
    {
      twitch,
      fetchDropsBadges: (request) => fetchDropsAlertsBadges(request ?? {}),
    },
    { dataDir },
  );

  const active = snapshot.campaigns.filter((candidate) => candidate.status === "active");
  console.log(
    `Saved ${snapshot.campaigns.length} campaign candidates (${active.length} currently within listed dates).`,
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

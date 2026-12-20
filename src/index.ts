import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { classifyBadges } from "./classify.js";
import { fetchDropsAlertsBadges } from "./drops-alerts.js";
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

  console.log("Fetching Twitch global chat badge definitions...");
  const twitch = new TwitchClient(clientId, clientSecret);
  const [sets, sourceResponse] = await Promise.all([
    twitch.getGlobalBadges(),
    fetchDropsAlertsBadges(),
  ]);

  const logins = sourceResponse.badges.flatMap((badge) => [
    ...(badge.requirement?.channels ?? []),
    ...(badge.liveChannels ?? []).flatMap((channel) => channel.login ? [channel.login] : []),
  ]);
  console.log(`Checking live state for up to ${new Set(logins).size} referenced channel logins...`);
  const streams = logins.length ? await twitch.getLiveStreams(logins) : [];

  const candidates = classifyBadges(sourceResponse.badges, sets, streams);
  const snapshot = {
    generatedAt: new Date().toISOString(),
    sourceRefreshAt: sourceResponse.refreshedAt,
    twitchGlobalBadgeSets: sets,
    campaigns: candidates,
    liveStreams: streams,
    limitations: [
      "This tool discovers candidates only; it does not connect as a viewer.",
      "A live channel or a badge definition does not prove campaign eligibility.",
      "Drops Alerts is a third-party source; its campaign metadata is not official Twitch confirmation.",
      "No watch progress, entitlement, ownership or claim endpoint is used.",
    ],
  };

  await mkdir("data", { recursive: true });
  const outputPath = join("data", "latest-snapshot.json");
  await writeFile(outputPath, JSON.stringify(snapshot, null, 2), "utf8");

  const active = candidates.filter((candidate) => candidate.status === "active");
  console.log(`Saved ${candidates.length} campaign candidates (${active.length} currently within listed dates).`);
  console.log(`Twitch global badge sets: ${sets.length}; live channels found by Helix: ${streams.length}.`);
  console.log(`Snapshot: ${outputPath}`);
  console.log("Reminder: candidate metadata is not proof of account eligibility or watch progress.");
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

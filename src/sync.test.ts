import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runSync, type DropsFetcher, type TwitchReader } from "./sync.js";
import type {
  DropsAlertsBadge,
  DropsAlertsBadgesResponse,
  DropsAlertsFetchResult,
  TrackerSnapshot,
  TwitchBadgeSet,
  TwitchStream,
} from "./types.js";

const NOW = new Date("2026-12-10T00:00:00.000Z");

const sourceBadge: DropsAlertsBadge = {
  setId: "event-badge",
  versionId: "1",
  title: "Source title",
  requirement: {
    source: "DROPS",
    watchTimeOnly: true,
    requiredMinutes: 60,
    requiredSubs: 0,
    startAt: "2026-12-01T00:00:00Z",
    endAt: "2026-12-31T00:00:00Z",
    campaignId: "campaign-1",
    campaignName: "Test campaign",
    channels: ["ExampleChannel"],
    channelCount: 1,
  },
  liveChannels: [{ login: "ExampleChannel" }],
};

const badgeSets: TwitchBadgeSet[] = [{
  set_id: "event-badge",
  versions: [{
    id: "1",
    title: "Helix title",
    description: "This badge was earned by watching ExampleChannel for 60 minutes.",
    image_url_1x: "https://example.invalid/1x.png",
    image_url_2x: "https://example.invalid/2x.png",
    image_url_4x: "https://example.invalid/4x.png",
    click_action: null,
    click_url: null,
  }],
}];

const liveStreams: TwitchStream[] = [{
  id: "stream-1",
  user_id: "user-1",
  user_login: "examplechannel",
  user_name: "ExampleChannel",
  game_id: "1",
  game_name: "Category",
  title: "Live",
  viewer_count: 10,
  started_at: "2026-12-10T00:00:00Z",
}];

function twitchReader(overrides: Partial<TwitchReader> = {}): TwitchReader & {
  requestedLogins: string[][];
} {
  const requestedLogins: string[][] = [];
  return {
    requestedLogins,
    getGlobalBadges: overrides.getGlobalBadges ?? (async () => badgeSets),
    getLiveStreams: overrides.getLiveStreams ?? (async (logins) => {
      requestedLogins.push(logins);
      return liveStreams.filter((stream) => logins.includes(stream.user_login));
    }),
  };
}

function dropsResult(overrides: Partial<DropsAlertsFetchResult> = {}): DropsAlertsFetchResult {
  return {
    badges: [sourceBadge],
    refreshedAt: "2026-12-10T00:00:00Z",
    etag: "\"etag-1\"",
    notModified: false,
    ...overrides,
  };
}

async function tempDataDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "badges-sync-"));
}

async function readSnapshot(dataDir: string): Promise<TrackerSnapshot> {
  return JSON.parse(await readFile(join(dataDir, "latest-snapshot.json"), "utf8")) as TrackerSnapshot;
}

test("writes a complete discovery-only snapshot and caches Drops Alerts metadata", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const twitch = twitchReader();
  const snapshot = await runSync(
    {
      twitch,
      fetchDropsBadges: async () => dropsResult(),
      now: () => NOW,
    },
    { dataDir },
  );

  assert.equal(snapshot.schemaVersion, 1);
  assert.equal(snapshot.generatedAt, NOW.toISOString());
  assert.equal(snapshot.dataFreshness, "current");
  assert.equal(snapshot.staleSince, null);
  assert.equal(snapshot.sources.twitchGlobalBadges.status, "ok");
  assert.equal(snapshot.sources.dropsAlerts.status, "ok");
  assert.equal(snapshot.sources.twitchStreams.status, "ok");
  assert.deepEqual(twitch.requestedLogins, [["examplechannel"]]);

  assert.equal(snapshot.campaigns.length, 1);
  const campaign = snapshot.campaigns[0]!;
  assert.equal(campaign.badgeTitle, "Helix title");
  assert.equal(campaign.confidence, "candidate");
  assert.equal(campaign.candidateKind, "direct-watch");
  assert.equal(campaign.evolvesFrom, null);
  assert.equal(campaign.collection, null);
  assert.equal(campaign.repeat, null);
  assert.deepEqual(campaign.caveats, []);
  assert.equal(campaign.status, "active");
  assert.equal(campaign.liveChannels[0]?.isLiveAccordingToHelix, true);
  assert.deepEqual(snapshot.campaignGroups, [{
    campaignId: "campaign-1",
    campaignName: "Test campaign",
    badgeKeys: ["event-badge:1"],
    badgeCount: 1,
  }]);

  const onDisk = await readSnapshot(dataDir);
  assert.deepEqual(onDisk, snapshot);

  const cache = JSON.parse(await readFile(join(dataDir, "drops-alerts-cache.json"), "utf8")) as {
    etag: string;
    response: DropsAlertsBadgesResponse;
  };
  assert.equal(cache.etag, "\"etag-1\"");
  assert.equal(cache.response.badges.length, 1);
  assert.equal(cache.response.refreshedAt, "2026-12-10T00:00:00Z");

  const files = await readdir(dataDir);
  assert.deepEqual(files.sort(), ["drops-alerts-cache.json", "latest-snapshot.json"]);
});

test("sends cached ETag and payload and reuses data on 304 Not Modified", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  await runSync(
    { twitch: twitchReader(), fetchDropsBadges: async () => dropsResult(), now: () => NOW },
    { dataDir },
  );

  const received: Array<Parameters<DropsFetcher>[0]> = [];
  const snapshot = await runSync(
    {
      twitch: twitchReader(),
      fetchDropsBadges: async (request) => {
        received.push(request);
        return {
          badges: request?.cached?.badges ?? [],
          refreshedAt: request?.cached?.refreshedAt ?? null,
          etag: request?.etag ?? null,
          notModified: true,
        };
      },
      now: () => new Date("2026-12-10T00:05:00.000Z"),
    },
    { dataDir },
  );

  assert.equal(received.length, 1);
  assert.equal(received[0]?.etag, "\"etag-1\"");
  assert.equal(received[0]?.cached?.badges.length, 1);
  assert.equal(snapshot.sources.dropsAlerts.status, "not-modified");
  assert.equal(snapshot.dataFreshness, "current");
  assert.equal(snapshot.campaigns.length, 1);
  assert.ok(snapshot.limitations.some((line) => line.includes("304")));
});

test("does not crash when Drops Alerts is unavailable and no previous snapshot exists", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const snapshot = await runSync(
    {
      twitch: twitchReader(),
      fetchDropsBadges: async () => {
        throw new Error("Drops Alerts rate limit reached");
      },
      now: () => NOW,
    },
    { dataDir },
  );

  assert.equal(snapshot.dataFreshness, "unavailable");
  assert.equal(snapshot.sources.dropsAlerts.status, "unavailable");
  assert.equal(snapshot.sources.dropsAlerts.error, "Drops Alerts rate limit reached");
  assert.equal(snapshot.sources.twitchGlobalBadges.status, "ok");
  assert.equal(snapshot.sources.twitchStreams.status, "skipped");
  assert.equal(snapshot.campaigns.length, 0);
  assert.equal(snapshot.twitchGlobalBadgeSets.length, 1);
  assert.ok(snapshot.limitations.some((line) => line.includes("no previous campaigns")));
  assert.equal((await readSnapshot(dataDir)).dataFreshness, "unavailable");
});

test("falls back to stale copied campaigns when Drops Alerts is unavailable", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  await runSync(
    { twitch: twitchReader(), fetchDropsBadges: async () => dropsResult(), now: () => NOW },
    { dataDir },
  );

  const later = new Date("2026-12-10T01:00:00.000Z");
  const snapshot = await runSync(
    {
      twitch: twitchReader(),
      fetchDropsBadges: async () => {
        throw new Error("HTTP 429");
      },
      now: () => later,
    },
    { dataDir },
  );

  assert.equal(snapshot.dataFreshness, "stale");
  assert.equal(snapshot.staleSince, NOW.toISOString());
  assert.equal(snapshot.campaigns.length, 1);
  const stale = snapshot.campaigns[0]!;
  assert.equal(stale.confidence, "candidate");
  assert.equal(stale.candidateKind, "direct-watch");
  assert.equal(stale.evolvesFrom, null);
  assert.equal(stale.collection, null);
  assert.equal(stale.repeat, null);
  assert.equal(stale.status, "active");
  assert.equal(stale.liveChannels[0]?.isLiveAccordingToHelix, null);
  assert.ok(stale.reasons.some((reason) => reason.includes("Stale data")));
  assert.ok(stale.caveats.some((caveat) => caveat.includes("Stale data")));
  assert.ok(snapshot.limitations.some((line) => line.includes("stale copies")));
});

test("stores campaignGroups for multiple badges of one campaign without merging their conditions", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const secondDefinition = badgeSets[0]!;
  const twoBadgeSets: TwitchBadgeSet[] = [
    badgeSets[0]!,
    {
      set_id: "event-badge-2",
      versions: [{
        ...secondDefinition.versions[0]!,
        id: "1",
        title: "Second badge",
        description: "This badge was earned by watching ExampleChannel for 90 minutes.",
      }],
    },
  ];
  const secondBadge: DropsAlertsBadge = {
    ...sourceBadge,
    setId: "event-badge-2",
    versionId: "1",
    requirement: {
      ...sourceBadge.requirement!,
      requiredMinutes: 90,
      channels: ["examplechannel", "secondchannel"],
      channelCount: 2,
    },
    liveChannels: [],
  };

  const snapshot = await runSync(
    {
      twitch: twitchReader({ getGlobalBadges: async () => twoBadgeSets }),
      fetchDropsBadges: async () => dropsResult({ badges: [sourceBadge, secondBadge] }),
      now: () => NOW,
    },
    { dataDir },
  );

  assert.equal(snapshot.campaigns.length, 2);
  assert.equal(snapshot.campaigns[0]?.requiredMinutes, 60);
  assert.equal(snapshot.campaigns[1]?.requiredMinutes, 90);
  assert.deepEqual(snapshot.campaigns[0]?.channelLogins, ["examplechannel"]);
  assert.deepEqual(snapshot.campaigns[1]?.channelLogins, ["examplechannel", "secondchannel"]);
  assert.deepEqual(snapshot.campaignGroups, [{
    campaignId: "campaign-1",
    campaignName: "Test campaign",
    badgeKeys: ["event-badge:1", "event-badge-2:1"],
    badgeCount: 2,
  }]);
});

test("marks campaign mapping unknown when Helix global badge definitions are unavailable", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const snapshot = await runSync(
    {
      twitch: twitchReader({
        getGlobalBadges: async () => {
          throw new Error("Twitch Helix chat/badges/global failed: HTTP 503.");
        },
      }),
      fetchDropsBadges: async () => dropsResult(),
      now: () => NOW,
    },
    { dataDir },
  );

  assert.equal(snapshot.dataFreshness, "partial");
  assert.equal(snapshot.sources.twitchGlobalBadges.status, "unavailable");
  assert.equal(snapshot.sources.dropsAlerts.status, "ok");
  assert.equal(snapshot.campaigns[0]?.confidence, "unknown");
  assert.ok(snapshot.limitations.some((line) => line.includes("badge definitions were unavailable")));
});

test("keeps channel live state unknown and reports partial data when Helix streams are unavailable", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const snapshot = await runSync(
    {
      twitch: twitchReader({
        getLiveStreams: async () => {
          throw new Error("Twitch Helix streams rate limit reached.");
        },
      }),
      fetchDropsBadges: async () => dropsResult(),
      now: () => NOW,
    },
    { dataDir },
  );

  assert.equal(snapshot.dataFreshness, "partial");
  assert.equal(snapshot.sources.twitchStreams.status, "unavailable");
  assert.equal(snapshot.campaigns[0]?.confidence, "candidate");
  assert.equal(snapshot.campaigns[0]?.liveChannels[0]?.isLiveAccordingToHelix, null);
  assert.ok(snapshot.limitations.some((line) => line.includes("live status is unknown")));
});

test("ignores a corrupted cache and still completes the sync", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  await writeFile(join(dataDir, "drops-alerts-cache.json"), "{broken", "utf8");
  await writeFile(join(dataDir, "latest-snapshot.json"), "null", "utf8");

  const received: Array<Parameters<DropsFetcher>[0]> = [];
  const snapshot = await runSync(
    {
      twitch: twitchReader(),
      fetchDropsBadges: async (request) => {
        received.push(request);
        return dropsResult();
      },
      now: () => NOW,
    },
    { dataDir },
  );

  assert.equal(received[0]?.etag, undefined);
  assert.equal(received[0]?.cached, undefined);
  assert.equal(snapshot.dataFreshness, "current");
  assert.equal(snapshot.campaigns.length, 1);
});

test("redacts configured secrets from source errors stored in the snapshot", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const snapshot = await runSync(
    {
      twitch: twitchReader(),
      fetchDropsBadges: async () => {
        throw new Error("request failed with secret-token-value in details");
      },
      now: () => NOW,
    },
    { dataDir, redactSecrets: ["secret-token-value"] },
  );

  assert.equal(snapshot.sources.dropsAlerts.error, "request failed with [REDACTED] in details");
  const raw = await readFile(join(dataDir, "latest-snapshot.json"), "utf8");
  assert.ok(!raw.includes("secret-token-value"));
  assert.ok(raw.includes("[REDACTED]"));
});

test("skips the live-stream query when there are no referenced channel logins", async (t) => {
  const dataDir = await tempDataDir();
  t.after(() => rm(dataDir, { recursive: true, force: true }));

  const noChannels: DropsAlertsBadge = {
    ...sourceBadge,
    requirement: { ...sourceBadge.requirement!, channels: [], channelCount: 0 },
    liveChannels: [],
  };
  const twitch = twitchReader();
  const snapshot = await runSync(
    {
      twitch,
      fetchDropsBadges: async () => dropsResult({ badges: [noChannels] }),
      now: () => NOW,
    },
    { dataDir },
  );

  assert.deepEqual(twitch.requestedLogins, []);
  assert.equal(snapshot.sources.twitchStreams.status, "ok");
  assert.equal(snapshot.campaigns[0]?.channelListComplete, true);
});

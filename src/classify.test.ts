import test from "node:test";
import assert from "node:assert/strict";
import { classifyBadges, deriveCampaignStatus, groupCampaignsByCampaignId } from "./classify.js";
import type { DropsAlertsBadge, TwitchBadgeSet, TwitchStream } from "./types.js";

const badge: DropsAlertsBadge = {
  setId: "event-badge",
  versionId: "1",
  title: "Event Badge",
  requirement: {
    source: "DROPS",
    watchTimeOnly: true,
    requiredMinutes: 30,
    requiredSubs: 0,
    startAt: "2026-12-01T00:00:00.000Z",
    endAt: "2026-12-31T00:00:00.000Z",
    campaignId: "campaign-1",
    campaignName: "Test campaign",
    channels: ["examplechannel"],
    channelCount: 1,
  },
  liveChannels: [{ login: "examplechannel" }],
};

const definitions: TwitchBadgeSet[] = [{
  set_id: "event-badge",
  versions: [{
    id: "1",
    title: "Event Badge",
    description: "This badge was earned by watching ExampleChannel for 30 minutes.",
    image_url_1x: "",
    image_url_2x: "",
    image_url_4x: "",
    click_action: null,
    click_url: null,
  }],
}];

function helixDefinition(
  setId: string,
  versionId: string,
  title: string,
  description: string,
): TwitchBadgeSet {
  return {
    set_id: setId,
    versions: [{
      id: versionId,
      title,
      description,
      image_url_1x: "",
      image_url_2x: "",
      image_url_4x: "",
      click_action: null,
      click_url: null,
    }],
  };
}

test("matches only exact global setId + versionId and leaves campaign as candidate", () => {
  const result = classifyBadges([badge], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result.length, 1);
  assert.equal(result[0]?.status, "active");
  assert.equal(result[0]?.confidence, "candidate");
  assert.equal(result[0]?.key, "event-badge:1");
});

test("does not promote a badge version absent from current Helix definitions", () => {
  const result = classifyBadges([badge], [], [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.confidence, "unknown");
  assert.ok(result[0]?.reasons.some((reason) => reason.includes("not found")));
});

test("does not treat unknown subscription requirement as free", () => {
  const { requiredSubs: _requiredSubs, ...requirementWithoutSubs } = badge.requirement!;
  const uncertain: DropsAlertsBadge = {
    ...badge,
    requirement: requirementWithoutSubs,
  };
  const result = classifyBadges([uncertain], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.confidence, "unknown");
});

test("marks a campaign ended at its exact end timestamp", () => {
  const result = classifyBadges([badge], definitions, [], new Date("2026-12-31T00:00:00Z"));
  assert.equal(result[0]?.status, "ended");
});

test("uses Helix only to confirm current live state, not campaign eligibility", () => {
  const streams: TwitchStream[] = [{
    id: "stream-1",
    user_id: "user-1",
    user_login: "examplechannel",
    user_name: "ExampleChannel",
    game_id: "1",
    game_name: "Category",
    title: "Live",
    viewer_count: 100,
    started_at: "2026-12-10T00:00:00Z",
  }];
  const result = classifyBadges([badge], definitions, streams, new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.liveChannels[0]?.isLiveAccordingToHelix, true);
  assert.equal(result[0]?.confidence, "candidate");
});

test("distinguishes unavailable Helix streams from a confirmed offline channel", () => {
  const unknown = classifyBadges([badge], definitions, null, new Date("2026-12-10T00:00:00Z"));
  assert.equal(unknown[0]?.liveChannels[0]?.isLiveAccordingToHelix, null);

  const offline = classifyBadges([badge], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(offline[0]?.liveChannels[0]?.isLiveAccordingToHelix, false);
});

test("marks mapping unknown when Helix global badge definitions are unavailable", () => {
  const result = classifyBadges([badge], null, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.confidence, "unknown");
  assert.ok(result[0]?.reasons.some((reason) => reason.includes("unavailable")));
  assert.equal(result[0]?.evidence[1]?.confidence, "unknown");
});

test("matches set id and version id as an exact pair", () => {
  const cross: TwitchBadgeSet[] = [{
    set_id: "event-badge",
    versions: [{
      id: "2",
      title: "Other",
      description: "",
      image_url_1x: "",
      image_url_2x: "",
      image_url_4x: "",
      click_action: null,
      click_url: null,
    }],
  }, {
    set_id: "other-set",
    versions: [{
      id: "1",
      title: "Other",
      description: "",
      image_url_1x: "",
      image_url_2x: "",
      image_url_4x: "",
      click_action: null,
      click_url: null,
    }],
  }];
  const result = classifyBadges([badge], cross, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.confidence, "unknown");
  assert.ok(result[0]?.reasons.some((reason) => reason.includes("not found")));
});

test("uses matched Helix badge definition title and description over third-party text", () => {
  const thirdParty: DropsAlertsBadge = { ...badge, title: "Third-party title", description: "Third-party" };
  const helix: TwitchBadgeSet[] = [{
    set_id: "event-badge",
    versions: [{
      id: "1",
      title: "Official Helix Title",
      description: "Official description",
      image_url_1x: "",
      image_url_2x: "",
      image_url_4x: "",
      click_action: null,
      click_url: null,
    }],
  }];
  const result = classifyBadges([thirdParty], helix, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.badgeTitle, "Official Helix Title");
  assert.equal(result[0]?.badgeDescription, "Official description");
});

test("derives status only from valid source dates", () => {
  const now = new Date("2026-12-10T00:00:00Z");
  assert.equal(deriveCampaignStatus("2026-12-01T00:00:00Z", "2026-12-31T00:00:00Z", now), "active");
  assert.equal(deriveCampaignStatus("2026-12-11T00:00:00Z", "2026-12-31T00:00:00Z", now), "upcoming");
  assert.equal(deriveCampaignStatus("2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z", now), "ended");
  assert.equal(deriveCampaignStatus(null, null, now), "unknown");
  assert.equal(deriveCampaignStatus("not-a-date", "2026-12-31T00:00:00Z", now), "unknown");
  assert.equal(deriveCampaignStatus("2026-01-01T00:00:00Z", "not-a-date", now), "unknown");
  assert.equal(deriveCampaignStatus("2026-12-31T00:00:00Z", "2026-12-01T00:00:00Z", now), "unknown");
  assert.equal(deriveCampaignStatus("2026-12-11T00:00:00Z", null, now), "upcoming");
  assert.equal(deriveCampaignStatus("2026-12-01T00:00:00Z", null, now), "unknown");
  assert.equal(deriveCampaignStatus(null, "2026-12-01T00:00:00Z", now), "ended");
  assert.equal(deriveCampaignStatus(null, "2026-12-31T00:00:00Z", now), "unknown");
  assert.equal(deriveCampaignStatus("2026-12-01T00:00:00Z", "2026-12-10T00:00:00Z", now), "ended");
});

test("marks campaigns with missing or reversed dates as unknown confidence", () => {
  const missingDates: DropsAlertsBadge = {
    ...badge,
    requirement: { ...badge.requirement!, startAt: null, endAt: null },
  };
  const missing = classifyBadges([missingDates], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(missing[0]?.status, "unknown");
  assert.equal(missing[0]?.confidence, "unknown");

  const reversed: DropsAlertsBadge = {
    ...badge,
    requirement: { ...badge.requirement!, startAt: "2026-12-31T00:00:00Z", endAt: "2026-12-01T00:00:00Z" },
  };
  const reversedResult = classifyBadges([reversed], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(reversedResult[0]?.status, "unknown");
  assert.equal(reversedResult[0]?.confidence, "unknown");
});

test("keeps unknown or non-positive requiredMinutes as unknown", () => {
  const { requiredMinutes: _requiredMinutes, ...withoutMinutes } = badge.requirement!;
  const cases: DropsAlertsBadge[] = [
    { ...badge, requirement: withoutMinutes },
    { ...badge, requirement: { ...badge.requirement!, requiredMinutes: 0 } },
    { ...badge, requirement: { ...badge.requirement!, requiredMinutes: Number.NaN } },
  ];
  for (const entry of cases) {
    const result = classifyBadges([entry], definitions, [], new Date("2026-12-10T00:00:00Z"));
    assert.equal(result[0]?.confidence, "unknown");
  }
  const nonFinite = classifyBadges(cases, definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(nonFinite[0]?.requiredMinutes, null);
  assert.equal(nonFinite[1]?.requiredMinutes, 0);
  assert.equal(nonFinite[2]?.requiredMinutes, null);
});

test("rejects non-DROPS requirements and missing requirement metadata without promoting them", () => {
  const otherSource: DropsAlertsBadge = {
    ...badge,
    requirement: { ...badge.requirement!, source: "SOMETHING_ELSE" },
  };
  const other = classifyBadges([otherSource], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(other[0]?.confidence, "unknown");
  assert.ok(other[0]?.reasons.some((reason) => reason.includes("not confirmed as a Drops")));

  const noRequirement: DropsAlertsBadge = { ...badge, requirement: null };
  const missing = classifyBadges([noRequirement], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(missing[0]?.confidence, "unknown");
  assert.equal(missing[0]?.status, "unknown");
  assert.ok(missing[0]?.reasons.some((reason) => reason.includes("missing")));
});

test("skips Twitch description pseudo-requirements and malformed badge entries", () => {
  const descriptionRequirement: DropsAlertsBadge = {
    ...badge,
    requirement: { ...badge.requirement!, source: "TWITCH_DESCRIPTION" },
  };
  const malformed = { setId: "x" } as unknown as DropsAlertsBadge;
  const result = classifyBadges(
    [descriptionRequirement, malformed, null as unknown as DropsAlertsBadge],
    definitions,
    [],
    new Date("2026-12-10T00:00:00Z"),
  );
  assert.equal(result.length, 0);
});

test("records channel list completeness without pretending a partial list is complete", () => {
  const partial: DropsAlertsBadge = {
    ...badge,
    requirement: { ...badge.requirement!, channels: ["one"], channelCount: 3 },
  };
  const result = classifyBadges([partial], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.channelListComplete, false);
  assert.equal(result[0]?.confidence, "candidate");
  assert.ok(result[0]?.reasons.some((reason) => reason.includes("incomplete")));

  const anyChannel: DropsAlertsBadge = {
    ...badge,
    requirement: { ...badge.requirement!, channels: [], channelCount: 0 },
    liveChannels: [],
  };
  const anyResult = classifyBadges([anyChannel], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(anyResult[0]?.channelListComplete, true);
});

test("does not confirm a collection that may require paid or subscription rewards", () => {
  const collection: DropsAlertsBadge = {
    ...badge,
    requirement: { ...badge.requirement!, collection: { completeAll: true } },
  };
  const result = classifyBadges([collection], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.confidence, "unknown");
});

test("stamps evidence with the injected observation time", () => {
  const observedAt = "2026-12-10T12:34:56.000Z";
  const result = classifyBadges(
    [badge],
    definitions,
    [],
    new Date("2026-12-10T00:00:00Z"),
    observedAt,
  );
  assert.equal(result[0]?.evidence[0]?.observedAt, observedAt);
  assert.equal(result[0]?.evidence[1]?.observedAt, observedAt);
  assert.equal(result[0]?.evidence[1]?.confidence, "confirmed");
});

test("classifies a clear watch-to-earn badge as direct-watch", () => {
  const result = classifyBadges([badge], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.confidence, "candidate");
  assert.equal(result[0]?.candidateKind, "direct-watch");
  assert.equal(result[0]?.evolvesFrom, null);
  assert.equal(result[0]?.collection, null);
  assert.equal(result[0]?.repeat, null);
  assert.deepEqual(result[0]?.caveats, []);
});

test("does not treat watchTimeOnly=true as sufficient for an unknown badge mechanism", () => {
  const supportDefinition = helixDefinition(
    "support-badge",
    "1",
    "Support Badge",
    "This Chat Badge was earned by supporting the 2026 League of Legends World Championship!",
  );
  const supportBadge: DropsAlertsBadge = {
    ...badge,
    setId: "support-badge",
    title: "Support Badge",
    description: "This Chat Badge was earned by supporting the 2026 League of Legends World Championship!",
    liveChannels: [],
  };
  const result = classifyBadges(
    [supportBadge],
    [supportDefinition],
    [],
    new Date("2026-12-10T00:00:00Z"),
  );
  assert.equal(result[0]?.watchTimeOnly, true);
  assert.equal(result[0]?.confidence, "candidate");
  assert.equal(result[0]?.candidateKind, "unknown");
  assert.ok(
    result[0]?.caveats.some(
      (caveat) => caveat.includes("watchTimeOnly=true") && caveat.includes("does not confirm"),
    ),
  );
  assert.ok(
    result[0]?.caveats.some((caveat) => caveat.includes("could not be determined")),
  );
});

test("classifies blastoise as evolution despite watchTimeOnly=true and preserves its metadata", () => {
  const blastoiseDefinition = helixDefinition(
    "blastoise",
    "1",
    "Blastoise",
    "This badge was earned by evolving a badge from the Pokémon First Partners Collection campaign.",
  );
  const blastoise: DropsAlertsBadge = {
    setId: "blastoise",
    versionId: "1",
    title: "Blastoise",
    requirement: {
      source: "DROPS",
      watchTimeOnly: true,
      requiredMinutes: 20,
      requiredSubs: 0,
      startAt: "2026-10-16T17:00:00.000Z",
      endAt: "2027-01-30T22:59:59.999Z",
      campaignId: "campaign-evolutions",
      campaignName: "Pokemon Evolutions",
      channels: [],
      channelCount: 0,
      collection: { chestSize: null, completeAll: false },
      repeat: { everyHours: 24, times: 3 },
      evolvesFrom: { setId: "wartortle", versionId: "1" },
    },
    liveChannels: [],
  };

  const result = classifyBadges(
    [blastoise],
    [blastoiseDefinition],
    [],
    new Date("2026-12-20T00:00:00.000Z"),
  );
  assert.equal(result[0]?.confidence, "candidate");
  assert.equal(result[0]?.candidateKind, "evolution");
  assert.notEqual(result[0]?.candidateKind, "direct-watch");
  assert.deepEqual(result[0]?.evolvesFrom, { setId: "wartortle", versionId: "1" });
  assert.deepEqual(result[0]?.collection, { chestSize: null, completeAll: false });
  assert.deepEqual(result[0]?.repeat, { everyHours: 24, times: 3 });
  assert.ok(
    result[0]?.caveats.some(
      (caveat) => caveat.includes("watchTimeOnly=true") && caveat.includes("evolving"),
    ),
  );
});

test("keeps proto-man as direct-watch and records its incomplete channel list as a caveat", () => {
  const protoManDefinition = helixDefinition(
    "proto-man",
    "1",
    "Proto Man",
    "This badge was earned by watching the 2026 Mega Man Anniversary Stream.",
  );
  const channelLogins = ["jessecox", "dechartgames", "scott_falco", "whoischelsea", "mcd00dle"];
  const protoMan: DropsAlertsBadge = {
    setId: "proto-man",
    versionId: "1",
    title: "Proto Man",
    requirement: {
      source: "DROPS",
      watchTimeOnly: true,
      requiredMinutes: 15,
      requiredSubs: 0,
      startAt: "2026-12-16T21:00:00.000Z",
      endAt: "2026-12-16T23:54:59.999Z",
      campaignId: "campaign-proto-man",
      campaignName: "Proto Man",
      channels: channelLogins,
      channelCount: 9,
    },
    liveChannels: [],
  };

  const result = classifyBadges(
    [protoMan],
    [protoManDefinition],
    [],
    new Date("2026-12-17T00:00:00.000Z"),
  );
  assert.equal(result[0]?.confidence, "candidate");
  assert.equal(result[0]?.candidateKind, "direct-watch");
  assert.equal(result[0]?.channelListComplete, false);
  assert.equal(result[0]?.channelCount, 9);
  assert.deepEqual(result[0]?.channelLogins, channelLogins);
  assert.ok(
    result[0]?.caveats.some(
      (caveat) => caveat.includes("incomplete") && caveat.includes("9") && caveat.includes("5"),
    ),
  );
});

test("records the bronze-chain day-versus-minutes contradiction and classifies it as collection", () => {
  const bronzeChainDefinition = helixDefinition(
    "bronze-chain",
    "1",
    "Bronze Chain",
    "This badge was earned for watching 2 days of GTAVI during launch week.",
  );
  const bronzeChain: DropsAlertsBadge = {
    setId: "bronze-chain",
    versionId: "1",
    title: "Bronze Chain",
    requirement: {
      source: "DROPS",
      watchTimeOnly: true,
      requiredMinutes: 60,
      requiredSubs: 0,
      startAt: "2026-11-18T11:00:00.000Z",
      endAt: "2026-12-01T07:59:59.999Z",
      campaignId: "campaign-gtavi",
      campaignName: "GTAVI Launch Celebration",
      channels: [],
      channelCount: 0,
      collection: { chestSize: 6, completeAll: false },
      repeat: { everyHours: 24, times: 6 },
    },
    liveChannels: [],
  };

  const result = classifyBadges(
    [bronzeChain],
    [bronzeChainDefinition],
    [],
    new Date("2026-12-20T00:00:00.000Z"),
  );
  assert.equal(result[0]?.candidateKind, "collection");
  assert.notEqual(result[0]?.candidateKind, "direct-watch");
  assert.deepEqual(result[0]?.collection, { chestSize: 6, completeAll: false });
  assert.deepEqual(result[0]?.repeat, { everyHours: 24, times: 6 });
  assert.ok(
    result[0]?.caveats.some(
      (caveat) =>
        caveat.includes("2 days") &&
        caveat.includes("requiredMinutes=60") &&
        caveat.includes("contradictory"),
    ),
  );
  assert.ok(
    result[0]?.caveats.some(
      (caveat) => caveat.includes("repeatable reward-chain") && caveat.includes("times=6"),
    ),
  );
});

test("preserves null defaults when optional campaign metadata is absent", () => {
  const result = classifyBadges([badge], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(result[0]?.candidateKind, "direct-watch");
  assert.equal(result[0]?.evolvesFrom, null);
  assert.equal(result[0]?.collection, null);
  assert.equal(result[0]?.repeat, null);
  assert.deepEqual(result[0]?.caveats, []);

  const noRequirement: DropsAlertsBadge = { ...badge, requirement: null };
  const missing = classifyBadges([noRequirement], definitions, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(missing[0]?.candidateKind, "unknown");
  assert.equal(missing[0]?.evolvesFrom, null);
  assert.equal(missing[0]?.collection, null);
  assert.equal(missing[0]?.repeat, null);
  assert.ok(
    missing[0]?.caveats.some(
      (caveat) => caveat.includes("Requirement metadata is missing") && caveat.includes("unknown"),
    ),
  );
});

test("groups multiple badges of one campaign while preserving individual badge records", () => {
  const defs: TwitchBadgeSet[] = [
    helixDefinition(
      "campaign-one",
      "1",
      "First Badge",
      "This badge was earned by watching a streamer in the First Category for 30 minutes.",
    ),
    helixDefinition(
      "campaign-two",
      "1",
      "Second Badge",
      "This badge was earned by watching a streamer in the First Category for 90 minutes.",
    ),
  ];
  const first: DropsAlertsBadge = {
    ...badge,
    setId: "campaign-one",
    versionId: "1",
    title: "First Badge",
    requirement: {
      ...badge.requirement!,
      requiredMinutes: 30,
      channels: [],
      channelCount: 0,
      campaignId: "shared-campaign",
      campaignName: "Shared Campaign",
    },
    liveChannels: [],
  };
  const second: DropsAlertsBadge = {
    ...first,
    setId: "campaign-two",
    versionId: "1",
    title: "Second Badge",
    requirement: {
      ...first.requirement!,
      requiredMinutes: 90,
    },
  };

  const campaigns = classifyBadges([first, second], defs, [], new Date("2026-12-10T00:00:00Z"));
  assert.equal(campaigns.length, 2);
  assert.equal(campaigns[0]?.requiredMinutes, 30);
  assert.equal(campaigns[1]?.requiredMinutes, 90);
  assert.equal(campaigns[0]?.candidateKind, "direct-watch");
  assert.equal(campaigns[1]?.candidateKind, "direct-watch");

  const groups = groupCampaignsByCampaignId(campaigns);
  assert.deepEqual(groups, [{
    campaignId: "shared-campaign",
    campaignName: "Shared Campaign",
    badgeKeys: ["campaign-one:1", "campaign-two:1"],
    badgeCount: 2,
  }]);
});

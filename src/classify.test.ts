import test from "node:test";
import assert from "node:assert/strict";
import { classifyBadges, deriveCampaignStatus } from "./classify.js";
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
    description: "Test",
    image_url_1x: "",
    image_url_2x: "",
    image_url_4x: "",
    click_action: null,
    click_url: null,
  }],
}];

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

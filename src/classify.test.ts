import test from "node:test";
import assert from "node:assert/strict";
import { classifyBadges } from "./classify.js";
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

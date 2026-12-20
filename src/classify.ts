import type {
  CampaignCandidate,
  DropsAlertsBadge,
  TwitchBadgeSet,
  TwitchStream,
} from "./types.js";

function statusFor(startAt: string | null, endAt: string | null, now: Date): CampaignCandidate["status"] {
  if (!startAt || !endAt) return "unknown";
  const start = Date.parse(startAt);
  const end = Date.parse(endAt);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return "unknown";
  if (now.getTime() < start) return "upcoming";
  if (now.getTime() >= end) return "ended";
  return "active";
}

export function classifyBadges(
  sourceBadges: DropsAlertsBadge[],
  twitchSets: TwitchBadgeSet[],
  streams: TwitchStream[],
  now = new Date(),
): CampaignCandidate[] {
  const helixKeys = new Set(
    twitchSets.flatMap((set) => set.versions.map((version) => `${set.set_id}:${version.id}`)),
  );
  const liveByLogin = new Map(streams.map((stream) => [stream.user_login.toLowerCase(), stream]));

  return sourceBadges.flatMap((badge) => {
    const requirement = badge.requirement;
    if (!requirement || requirement.source !== "DROPS") return [];

    const key = `${badge.setId}:${badge.versionId}`;
    const matched = helixKeys.has(key);
    const reasons: string[] = [];

    if (!matched) reasons.push("Badge version was not found in the current Twitch Helix global badge definitions.");
    if (requirement.watchTimeOnly !== true) reasons.push("The source does not confirm a watch-time-only requirement.");
    if (typeof requirement.requiredMinutes !== "number" || requirement.requiredMinutes <= 0) {
      reasons.push("A positive watch-time requirement is not confirmed.");
    }
    if (requirement.requiredSubs !== 0) reasons.push("The source does not confirm zero subscription requirements.");
    if (!requirement.startAt || !requirement.endAt) reasons.push("Campaign dates are incomplete.");
    if (!requirement.campaignId) reasons.push("Campaign ID is missing.");
    if (!matched) reasons.push("Campaign-to-badge mapping is not independently confirmed by Twitch.");

    const channelLogins = (requirement.channels ?? []).map((login) => login.toLowerCase());
    const liveChannels = (badge.liveChannels ?? []).map((channel) => ({
      ...channel,
      isLiveAccordingToHelix: channel.login
        ? liveByLogin.has(channel.login.toLowerCase())
        : false,
    }));

    const category = requirement.categories?.[0]?.name ?? requirement.gameName ?? null;
    const completeCandidate =
      matched &&
      requirement.watchTimeOnly === true &&
      typeof requirement.requiredMinutes === "number" &&
      requirement.requiredMinutes > 0 &&
      requirement.requiredSubs === 0 &&
      Boolean(requirement.startAt && requirement.endAt && requirement.campaignId);

    return [{
      key,
      setId: badge.setId,
      versionId: badge.versionId,
      badgeTitle: badge.title ?? key,
      badgeDescription: badge.description ?? "",
      campaignName: requirement.campaignName ?? null,
      campaignId: requirement.campaignId ?? null,
      status: statusFor(requirement.startAt ?? null, requirement.endAt ?? null, now),
      startAt: requirement.startAt ?? null,
      endAt: requirement.endAt ?? null,
      requiredMinutes: requirement.requiredMinutes ?? null,
      requiredSubs: requirement.requiredSubs ?? null,
      watchTimeOnly: requirement.watchTimeOnly ?? null,
      category,
      channelLogins,
      channelCount: requirement.channelCount ?? null,
      liveChannels,
      confidence: completeCandidate ? "candidate" : "unknown",
      reasons: completeCandidate
        ? ["Candidate only: third-party campaign metadata is not an official Twitch eligibility or progress signal."]
        : reasons,
      evidence: [
        {
          source: "Drops Alerts /api/twitch/badges",
          observedAt: new Date().toISOString(),
          confidence: "candidate",
          note: "Third-party campaign metadata; not an official Twitch campaign confirmation.",
        },
        {
          source: "Twitch Helix Get Global Chat Badges",
          observedAt: new Date().toISOString(),
          confidence: matched ? "confirmed" : "unknown",
          note: matched ? "The exact setId + versionId exists in current global badge definitions." : "No exact match.",
        },
      ],
    }];
  });
}

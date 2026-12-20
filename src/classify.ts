import type {
  CampaignCandidate,
  CampaignLiveChannel,
  CampaignStatus,
  DropsAlertsBadge,
  DropsAlertsRequirement,
  TwitchBadgeSet,
  TwitchBadgeVersion,
  TwitchStream,
} from "./types.js";

const DROPS_SOURCE = "Drops Alerts /api/twitch/badges";
const HELIX_SOURCE = "Twitch Helix Get Global Chat Badges";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function cleanLogin(value: unknown): string | null {
  return cleanString(value)?.toLowerCase() ?? null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonNegativeInteger(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

function parseDateMs(value: string | null | undefined): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Derives campaign status strictly from the dates supplied by the source.
 *
 * Missing or invalid bounds never imply "active": with only one bound the
 * status is known only when it can already be decided (before a known start
 * or after a known end). A reversed interval is treated as unknown.
 */
export function deriveCampaignStatus(
  startAt: string | null | undefined,
  endAt: string | null | undefined,
  now: Date,
): CampaignStatus {
  const nowMs = now instanceof Date ? now.getTime() : Number.NaN;
  if (!Number.isFinite(nowMs)) return "unknown";

  const hasStart = startAt !== null && startAt !== undefined;
  const hasEnd = endAt !== null && endAt !== undefined;
  const start = hasStart ? parseDateMs(startAt) : null;
  const end = hasEnd ? parseDateMs(endAt) : null;

  if (hasStart && start === null) return "unknown";
  if (hasEnd && end === null) return "unknown";

  if (start !== null && end !== null) {
    if (end < start) return "unknown";
    if (nowMs < start) return "upcoming";
    if (nowMs >= end) return "ended";
    return "active";
  }

  if (start !== null) return nowMs < start ? "upcoming" : "unknown";
  if (end !== null) return nowMs >= end ? "ended" : "unknown";
  return "unknown";
}

function liveStateFor(
  login: string | null,
  streams: TwitchStream[] | null,
  liveByLogin: Map<string, TwitchStream> | null,
): boolean | null {
  if (streams === null || !liveByLogin || !login) return null;
  return liveByLogin.has(login);
}

function collectChannelLogins(requirement: DropsAlertsRequirement | null): string[] {
  const raw = Array.isArray(requirement?.channels) ? requirement.channels : [];
  const unique = new Set<string>();
  for (const value of raw) {
    const login = cleanLogin(value);
    if (login) unique.add(login);
  }
  return [...unique];
}

function channelListAssessment(
  requirement: DropsAlertsRequirement,
  channelLogins: string[],
): { complete: boolean | null; note: string | null } {
  const count = nonNegativeInteger(requirement.channelCount);

  if (count === 0 && channelLogins.length === 0) {
    return {
      complete: true,
      note: "The source reports that any channel streaming the listed category can qualify.",
    };
  }
  if (count === 0 && channelLogins.length > 0) {
    return {
      complete: null,
      note: "The source reports channelCount=0 but also lists channel logins; channel eligibility is conflicting.",
    };
  }
  if (count !== null && count > 0 && channelLogins.length === count) {
    return { complete: true, note: null };
  }
  if (count !== null && count > channelLogins.length) {
    return {
      complete: false,
      note: `Participating channel list is incomplete: the source reports ${count} channel(s) but lists ${channelLogins.length}.`,
    };
  }
  if (count !== null && count > 0 && channelLogins.length > count) {
    return {
      complete: null,
      note: "The source lists more channel logins than channelCount reports; channel eligibility is conflicting.",
    };
  }
  return {
    complete: null,
    note: "Completeness of the participating channel list is unknown.",
  };
}

function buildHelixIndex(
  twitchSets: TwitchBadgeSet[] | null,
): Map<string, Map<string, TwitchBadgeVersion>> | null {
  if (!Array.isArray(twitchSets)) return null;

  const index = new Map<string, Map<string, TwitchBadgeVersion>>();
  for (const set of twitchSets) {
    if (!isRecord(set)) continue;
    const setId = cleanString(set.set_id);
    if (!setId || !Array.isArray(set.versions)) continue;

    let versions = index.get(setId);
    if (!versions) {
      versions = new Map<string, TwitchBadgeVersion>();
      index.set(setId, versions);
    }
    for (const version of set.versions) {
      if (!isRecord(version)) continue;
      const versionId = cleanString(version.id);
      if (versionId) versions.set(versionId, version);
    }
  }
  return index;
}

function buildLiveIndex(streams: TwitchStream[] | null): Map<string, TwitchStream> | null {
  if (!Array.isArray(streams)) return null;

  const index = new Map<string, TwitchStream>();
  for (const stream of streams) {
    if (!isRecord(stream)) continue;
    const login = cleanLogin(stream.user_login);
    if (login) index.set(login, stream);
  }
  return index;
}

function sourceLiveChannels(
  badge: DropsAlertsBadge,
  requirement: DropsAlertsRequirement | null,
): unknown[] {
  const nested = Array.isArray(requirement?.liveChannels) ? requirement.liveChannels : null;
  const topLevel = Array.isArray(badge.liveChannels) ? badge.liveChannels : null;

  if (nested && nested.length > 0) return nested;
  if (topLevel && topLevel.length > 0) return topLevel;
  return nested ?? topLevel ?? [];
}

/**
 * Classifies Drops Alerts badge entries against current Twitch Helix data.
 *
 * `twitchSets === null` and `streams === null` mean that the corresponding
 * source could not be read. They are deliberately different from an available
 * source that returned an empty array.
 */
export function classifyBadges(
  sourceBadges: DropsAlertsBadge[],
  twitchSets: TwitchBadgeSet[] | null,
  streams: TwitchStream[] | null,
  now = new Date(),
  observedAt?: string,
): CampaignCandidate[] {
  const observedAtIso =
    typeof observedAt === "string" && Number.isFinite(Date.parse(observedAt))
      ? new Date(observedAt).toISOString()
      : Number.isFinite(now instanceof Date ? now.getTime() : Number.NaN)
        ? now.toISOString()
        : new Date().toISOString();

  const helixIndex = buildHelixIndex(twitchSets);
  const helixAvailable = helixIndex !== null;
  const liveByLogin = buildLiveIndex(streams);

  const entries: unknown[] = Array.isArray(sourceBadges) ? sourceBadges : [];

  return entries.flatMap((rawBadge): CampaignCandidate[] => {
    if (!isRecord(rawBadge)) return [];
    const badge = rawBadge as unknown as DropsAlertsBadge;

    const setId = cleanString(badge.setId);
    const versionId = cleanString(badge.versionId);
    if (!setId || !versionId) return [];

    const rawRequirement = badge.requirement;
    if (isRecord(rawRequirement) && rawRequirement.source === "TWITCH_DESCRIPTION") {
      // Twitch's own subscription/watch badge description is not a Drops campaign.
      return [];
    }

    const requirement: DropsAlertsRequirement | null = isRecord(rawRequirement)
      ? (rawRequirement as DropsAlertsRequirement)
      : null;
    const matchedVersion = helixAvailable
      ? helixIndex?.get(setId)?.get(versionId) ?? null
      : null;
    const key = `${setId}:${versionId}`;

    const reasons: string[] = [];
    if (!helixAvailable) {
      reasons.push("Twitch Helix global badge definitions are unavailable; exact badge mapping could not be verified.");
    } else if (!matchedVersion) {
      reasons.push("Badge version was not found in the current Twitch Helix global badge definitions.");
    }

    if (!requirement) {
      reasons.push("Campaign requirement metadata is missing; campaign status and conditions are unknown.");
    } else if (requirement.source !== "DROPS") {
      reasons.push("The requirement source is not confirmed as a Drops campaign.");
    }

    const campaignId = cleanString(requirement?.campaignId);
    const campaignName = cleanString(requirement?.campaignName);
    const startAt = cleanString(requirement?.startAt);
    const endAt = cleanString(requirement?.endAt);
    const requiredMinutes = finiteNumber(requirement?.requiredMinutes);
    const requiredSubs = finiteNumber(requirement?.requiredSubs);
    const watchTimeOnly =
      typeof requirement?.watchTimeOnly === "boolean" ? requirement.watchTimeOnly : null;

    const startMs = parseDateMs(startAt);
    const endMs = parseDateMs(endAt);
    const datesComplete = startAt !== null && endAt !== null;
    const datesValid =
      datesComplete && startMs !== null && endMs !== null && endMs >= startMs;

    if (requirement) {
      if (requirement.watchTimeOnly !== true) {
        reasons.push("The source does not confirm a watch-time-only requirement.");
      }
      if (requiredMinutes === null || requiredMinutes <= 0) {
        reasons.push("A positive watch-time requirement is not confirmed.");
      }
      if (requiredSubs !== 0) {
        reasons.push("The source does not confirm zero subscription requirements.");
      }
      if (!datesComplete) {
        reasons.push("Campaign dates are incomplete.");
      } else if (startMs === null || endMs === null) {
        reasons.push("Campaign dates are invalid.");
      } else if (endMs < startMs) {
        reasons.push("Campaign end date is before its start date.");
      }
      if (!campaignId) {
        reasons.push("Campaign ID is missing.");
      }
      if (requirement.collection?.completeAll === true) {
        reasons.push(
          "The badge belongs to a collection that requires completing all rewards, which may include paid or subscription conditions.",
        );
      }
    }

    const categoryCandidates = Array.isArray(requirement?.categories) ? requirement.categories : [];
    const category =
      categoryCandidates
        .map((item) => (isRecord(item) ? cleanString(item.name) : null))
        .find((name): name is string => name !== null) ??
      cleanString(requirement?.gameName);

    const channelLogins = collectChannelLogins(requirement);
    const channelCount = nonNegativeInteger(requirement?.channelCount);
    const channelAssessment = requirement
      ? channelListAssessment(requirement, channelLogins)
      : { complete: null, note: null };

    const liveChannels: CampaignLiveChannel[] = sourceLiveChannels(badge, requirement).flatMap(
      (rawChannel): CampaignLiveChannel[] => {
        if (!isRecord(rawChannel)) return [];
        const channel = rawChannel as unknown as CampaignLiveChannel;
        const login = cleanLogin(channel.login);
        return [{
          ...channel,
          isLiveAccordingToHelix: liveStateFor(login, streams, liveByLogin),
        }];
      },
    );

    const completeCandidate =
      helixAvailable &&
      matchedVersion !== null &&
      requirement !== null &&
      requirement.source === "DROPS" &&
      watchTimeOnly === true &&
      requiredMinutes !== null &&
      requiredMinutes > 0 &&
      requiredSubs === 0 &&
      datesValid &&
      campaignId !== null &&
      requirement.collection?.completeAll !== true;

    const candidateReasons = [
      "Candidate only: third-party campaign metadata is not an official Twitch eligibility or progress signal.",
    ];
    if (channelAssessment.note) candidateReasons.push(channelAssessment.note);

    const helixTitle = cleanString(matchedVersion?.title);
    const badgeTitle = helixTitle ?? cleanString(badge.title) ?? key;
    const badgeDescription =
      typeof matchedVersion?.description === "string"
        ? matchedVersion.description
        : typeof badge.description === "string"
          ? badge.description
          : "";

    return [{
      key,
      setId,
      versionId,
      badgeTitle,
      badgeDescription,
      campaignName,
      campaignId,
      status: deriveCampaignStatus(startAt, endAt, now),
      startAt,
      endAt,
      requiredMinutes,
      requiredSubs,
      watchTimeOnly,
      category,
      channelLogins,
      channelCount,
      channelListComplete: channelAssessment.complete,
      liveChannels,
      confidence: completeCandidate ? "candidate" : "unknown",
      reasons: completeCandidate ? candidateReasons : reasons,
      evidence: [
        {
          source: DROPS_SOURCE,
          observedAt: observedAtIso,
          confidence: requirement ? "candidate" : "unknown",
          note: requirement
            ? "Third-party campaign metadata; not an official Twitch campaign confirmation."
            : "The source returned no requirement metadata for this badge.",
        },
        {
          source: HELIX_SOURCE,
          observedAt: observedAtIso,
          confidence: matchedVersion ? "confirmed" : "unknown",
          note: !helixAvailable
            ? "Global badge definitions were unavailable during this run; no mapping conclusion was possible."
            : matchedVersion
              ? "The exact setId + versionId exists in current global badge definitions; this confirms only the definition, not campaign eligibility."
              : "No exact setId + versionId match in current global badge definitions.",
        },
      ],
    }];
  });
}

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { classifyBadges, deriveCampaignStatus, groupCampaignsByCampaignId } from "./classify.js";
import type {
  CampaignCandidate,
  CampaignCollection,
  CampaignEvolvesFrom,
  CampaignLiveChannel,
  CampaignRepeat,
  CandidateKind,
  DropsAlertsBadge,
  DropsAlertsBadgesResponse,
  DropsAlertsFetchResult,
  SourceEvidence,
  SyncSourceState,
  TrackerSnapshot,
  TwitchBadgeSet,
  TwitchStream,
} from "./types.js";

export interface TwitchReader {
  getGlobalBadges(): Promise<TwitchBadgeSet[]>;
  getLiveStreams(logins: string[]): Promise<TwitchStream[]>;
}

export interface DropsRequest {
  etag?: string | null;
  cached?: DropsAlertsBadgesResponse | null;
}

export type DropsFetcher = (options?: DropsRequest) => Promise<DropsAlertsFetchResult>;

export interface SyncDependencies {
  twitch: TwitchReader;
  fetchDropsBadges: DropsFetcher;
  now?: () => Date;
}

export interface SyncOptions {
  dataDir?: string;
  /** Values that must never appear in snapshot source error messages. */
  redactSecrets?: string[];
}

interface DropsCache {
  etag: string;
  response: DropsAlertsBadgesResponse;
}

interface PreviousSnapshot {
  generatedAt: string | null;
  sourceRefreshAt: string | null;
  campaigns: CampaignCandidate[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function redactSecrets(message: string, secrets: string[] | undefined): string {
  let sanitized = message;
  for (const secret of secrets ?? []) {
    if (typeof secret === "string" && secret.length > 0) {
      sanitized = sanitized.split(secret).join("[REDACTED]");
    }
  }
  return sanitized;
}

function cleanString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function finiteNumberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function copyOptionalMetadata<T extends object>(value: unknown): T | null {
  return isRecord(value) ? ({ ...value } as T) : null;
}

function isCandidateKind(value: unknown): value is CandidateKind {
  return (
    value === "direct-watch" ||
    value === "evolution" ||
    value === "collection" ||
    value === "unknown"
  );
}

async function readJsonFile(path: string): Promise<unknown> {
  try {
    const text = await readFile(path, "utf8");
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  const temporaryPath = `${path}.${process.pid}.${Date.now()}.tmp`;
  try {
    await writeFile(temporaryPath, JSON.stringify(value, null, 2), "utf8");
    await rename(temporaryPath, path);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

function readDropsCache(value: unknown): DropsCache | null {
  if (!isRecord(value) || typeof value.etag !== "string" || !value.etag.trim()) return null;
  if (!isRecord(value.response) || !Array.isArray(value.response.badges)) return null;
  const refreshedAt = value.response.refreshedAt;
  if (refreshedAt !== null && typeof refreshedAt !== "string") return null;
  return {
    etag: value.etag,
    response: {
      badges: value.response.badges as DropsAlertsBadge[],
      refreshedAt,
    },
  };
}

function readPreviousSnapshot(value: unknown): PreviousSnapshot | null {
  if (!isRecord(value) || !Array.isArray(value.campaigns)) return null;
  return {
    generatedAt: cleanString(value.generatedAt),
    sourceRefreshAt: cleanString(value.sourceRefreshAt),
    campaigns: value.campaigns as CampaignCandidate[],
  };
}

function staleCampaignFromPrevious(
  raw: unknown,
  now: Date,
  previousGeneratedAt: string | null,
): CampaignCandidate | null {
  if (!isRecord(raw)) return null;
  const setId = cleanString(raw.setId);
  const versionId = cleanString(raw.versionId);
  if (!setId || !versionId) return null;

  const liveChannels: CampaignLiveChannel[] = Array.isArray(raw.liveChannels)
    ? raw.liveChannels.filter(isRecord).map((channel) => ({
        ...(channel as unknown as CampaignLiveChannel),
        isLiveAccordingToHelix: null,
      }))
    : [];
  const reasons = Array.isArray(raw.reasons)
    ? raw.reasons.filter((reason): reason is string => typeof reason === "string")
    : [];
  const rawCaveats = Array.isArray(raw.caveats)
    ? raw.caveats.filter((caveat): caveat is string => typeof caveat === "string")
    : [];
  const evidence = Array.isArray(raw.evidence)
    ? raw.evidence.filter(isRecord) as unknown as SourceEvidence[]
    : [];

  const staleNote =
    `Stale data: Drops Alerts was unavailable; this campaign was copied from the previous snapshot` +
    `${previousGeneratedAt ? ` generated at ${previousGeneratedAt}` : ""}. Live status was reset to unknown.`;
  const candidateKind: CandidateKind = isCandidateKind(raw.candidateKind) ? raw.candidateKind : "unknown";
  const missingKindCaveat = isCandidateKind(raw.candidateKind)
    ? []
    : ["Candidate classification metadata was missing in the previous snapshot; candidateKind defaulted to unknown."];

  return {
    key: cleanString(raw.key) ?? `${setId}:${versionId}`,
    setId,
    versionId,
    badgeTitle: cleanString(raw.badgeTitle) ?? `${setId}:${versionId}`,
    badgeDescription: typeof raw.badgeDescription === "string" ? raw.badgeDescription : "",
    campaignName: cleanString(raw.campaignName),
    campaignId: cleanString(raw.campaignId),
    status: deriveCampaignStatus(cleanString(raw.startAt), cleanString(raw.endAt), now),
    startAt: cleanString(raw.startAt),
    endAt: cleanString(raw.endAt),
    requiredMinutes: finiteNumberOrNull(raw.requiredMinutes),
    requiredSubs: finiteNumberOrNull(raw.requiredSubs),
    watchTimeOnly: typeof raw.watchTimeOnly === "boolean" ? raw.watchTimeOnly : null,
    category: cleanString(raw.category),
    channelLogins: Array.isArray(raw.channelLogins)
      ? raw.channelLogins.filter((login): login is string => typeof login === "string")
      : [],
    channelCount: finiteNumberOrNull(raw.channelCount),
    channelListComplete: typeof raw.channelListComplete === "boolean" ? raw.channelListComplete : null,
    liveChannels,
    candidateKind,
    evolvesFrom: copyOptionalMetadata<CampaignEvolvesFrom>(raw.evolvesFrom),
    collection: copyOptionalMetadata<CampaignCollection>(raw.collection),
    repeat: copyOptionalMetadata<CampaignRepeat>(raw.repeat),
    caveats: [...new Set([...rawCaveats, ...missingKindCaveat, staleNote])],
    confidence: raw.confidence === "candidate" ? "candidate" : "unknown",
    reasons: [...new Set([...reasons, staleNote])],
    evidence,
  };
}

function collectReferencedLogins(sourceBadges: DropsAlertsBadge[]): string[] {
  const logins = new Set<string>();
  const add = (value: unknown): void => {
    const login = cleanString(value)?.toLowerCase();
    if (login) logins.add(login);
  };

  for (const badge of sourceBadges) {
    if (!isRecord(badge)) continue;
    const requirement = isRecord(badge.requirement) ? badge.requirement : null;
    if (requirement?.source === "TWITCH_DESCRIPTION") continue;

    if (Array.isArray(requirement?.channels)) {
      for (const login of requirement.channels) add(login);
    }
    if (Array.isArray(requirement?.liveChannels)) {
      for (const channel of requirement.liveChannels) {
        if (isRecord(channel)) add(channel.login);
      }
    }
    if (Array.isArray(badge.liveChannels)) {
      for (const channel of badge.liveChannels) {
        if (isRecord(channel)) add(channel.login);
      }
    }
  }
  return [...logins];
}

function cachedPayload(response: DropsAlertsFetchResult): DropsAlertsBadgesResponse {
  return {
    badges: response.badges,
    refreshedAt: response.refreshedAt,
    ...(response.rateLimit ? { rateLimit: response.rateLimit } : {}),
  };
}

function baseLimitations(): string[] {
  return [
    "This tool discovers candidates only; it does not connect as a viewer.",
    "A live channel or a badge definition does not prove campaign eligibility.",
    "Drops Alerts is a third-party source; its campaign metadata is not official Twitch confirmation.",
    "No watch progress, entitlement, ownership or claim endpoint is used.",
  ];
}

/**
 * Runs one read-only sync and writes the latest snapshot. Failures of an
 * individual source are recorded in the snapshot rather than aborting the run.
 * Only filesystem failures are thrown.
 */
export async function runSync(
  dependencies: SyncDependencies,
  options: SyncOptions = {},
): Promise<TrackerSnapshot> {
  const dataDir = options.dataDir ?? join(process.cwd(), "data");
  const latestPath = join(dataDir, "latest-snapshot.json");
  const cachePath = join(dataDir, "drops-alerts-cache.json");
  const now = dependencies.now?.() ?? new Date();
  const generatedAt = now.toISOString();

  const [previousRaw, cacheRaw] = await Promise.all([
    readJsonFile(latestPath),
    readJsonFile(cachePath),
  ]);
  const previous = readPreviousSnapshot(previousRaw);
  const cache = readDropsCache(cacheRaw);

  const dropsRequest: DropsRequest = {};
  if (cache) {
    dropsRequest.etag = cache.etag;
    dropsRequest.cached = cache.response;
  }

  const badgesPromise = (async (): Promise<TwitchBadgeSet[]> => dependencies.twitch.getGlobalBadges())();
  const dropsPromise = (async (): Promise<DropsAlertsFetchResult> =>
    dependencies.fetchDropsBadges(dropsRequest))();

  const [badgesSettled, dropsSettled] = await Promise.allSettled([badgesPromise, dropsPromise]);

  let sets: TwitchBadgeSet[] | null = null;
  let badgesState: SyncSourceState;
  if (badgesSettled.status === "fulfilled") {
    sets = badgesSettled.value;
    badgesState = { status: "ok", observedAt: generatedAt, refreshedAt: null, error: null };
  } else {
    badgesState = {
      status: "unavailable",
      observedAt: null,
      refreshedAt: null,
      error: redactSecrets(errorMessage(badgesSettled.reason), options.redactSecrets),
    };
  }

  let dropsResult: DropsAlertsFetchResult | null = null;
  let dropsError: string | null = null;
  let dropsState: SyncSourceState;
  if (dropsSettled.status === "fulfilled") {
    dropsResult = dropsSettled.value;
    dropsState = {
      status: dropsResult.notModified ? "not-modified" : "ok",
      observedAt: generatedAt,
      refreshedAt: dropsResult.refreshedAt,
      error: null,
    };
  } else {
    dropsError = redactSecrets(errorMessage(dropsSettled.reason), options.redactSecrets);
    dropsState = {
      status: "unavailable",
      observedAt: null,
      refreshedAt: null,
      error: dropsError,
    };
  }

  let streams: TwitchStream[] | null = null;
  let streamsState: SyncSourceState;
  if (!dropsResult) {
    streamsState = {
      status: "skipped",
      observedAt: null,
      refreshedAt: null,
      error: null,
    };
  } else {
    const logins = collectReferencedLogins(dropsResult.badges);
    if (logins.length === 0) {
      streams = [];
      streamsState = { status: "ok", observedAt: generatedAt, refreshedAt: null, error: null };
    } else {
      try {
        streams = await dependencies.twitch.getLiveStreams(logins);
        streamsState = { status: "ok", observedAt: generatedAt, refreshedAt: null, error: null };
      } catch (error) {
        streams = null;
        streamsState = {
          status: "unavailable",
          observedAt: null,
          refreshedAt: null,
          error: redactSecrets(errorMessage(error), options.redactSecrets),
        };
      }
    }
  }

  let campaigns: CampaignCandidate[];
  let dataFreshness: TrackerSnapshot["dataFreshness"];
  let staleSince: string | null = null;

  if (dropsResult) {
    campaigns = classifyBadges(dropsResult.badges, sets, streams, now, generatedAt);
    dataFreshness =
      badgesSettled.status === "fulfilled" && streamsState.status !== "unavailable"
        ? "current"
        : "partial";
  } else {
    const previousCampaigns = previous
      ? previous.campaigns
          .map((campaign) => staleCampaignFromPrevious(campaign, now, previous.generatedAt))
          .filter((campaign): campaign is CampaignCandidate => campaign !== null)
      : [];
    if (previousCampaigns.length > 0) {
      campaigns = previousCampaigns;
      dataFreshness = "stale";
      staleSince = previous?.generatedAt ?? null;
    } else {
      campaigns = [];
      dataFreshness = "unavailable";
    }
  }

  const sourceRefreshAt = dropsResult?.refreshedAt
    ?? cache?.response.refreshedAt
    ?? previous?.sourceRefreshAt
    ?? null;

  const limitations = baseLimitations();
  if (dataFreshness === "stale") {
    limitations.push(
      "Drops Alerts was unavailable; campaign records are stale copies from the previous snapshot. Recheck dates and eligibility before using them.",
    );
  } else if (dataFreshness === "unavailable") {
    limitations.push("Campaign data is unavailable because Drops Alerts could not be read and no previous campaigns exist.");
  }
  if (sets === null) {
    limitations.push("Twitch global badge definitions were unavailable; badge-to-campaign mapping is unverified.");
  }
  if (streams === null && dropsResult) {
    limitations.push("Twitch live-stream checks were unavailable; channel live status is unknown, not confirmed offline.");
  }
  if (dropsResult && dropsResult.notModified) {
    limitations.push("Drops Alerts answered 304 Not Modified; the cached source payload was reused.");
  }

  const campaignGroups = groupCampaignsByCampaignId(campaigns);

  const snapshot: TrackerSnapshot = {
    schemaVersion: 1,
    generatedAt,
    dataFreshness,
    staleSince,
    sourceRefreshAt,
    sources: {
      twitchGlobalBadges: badgesState,
      dropsAlerts: dropsState,
      twitchStreams: streamsState,
    },
    twitchGlobalBadgeSets: sets ?? [],
    campaigns,
    campaignGroups,
    liveStreams: streams ?? [],
    limitations,
  };

  await mkdir(dataDir, { recursive: true });
  if (dropsResult?.etag) {
    const cacheValue: DropsCache = { etag: dropsResult.etag, response: cachedPayload(dropsResult) };
    await writeJsonAtomic(cachePath, cacheValue);
  } else if (dropsResult) {
    await rm(cachePath, { force: true }).catch(() => undefined);
  }
  await writeJsonAtomic(latestPath, snapshot);

  return snapshot;
}

export interface TwitchBadgeVersion {
  id: string;
  image_url_1x: string;
  image_url_2x: string;
  image_url_4x: string;
  title: string;
  description: string;
  click_action: string | null;
  click_url: string | null;
}

export interface TwitchBadgeSet {
  set_id: string;
  versions: TwitchBadgeVersion[];
}

export interface TwitchStream {
  id: string;
  user_id: string;
  user_login: string;
  user_name: string;
  game_id: string;
  game_name: string;
  title: string;
  viewer_count: number;
  started_at: string;
}

export interface DropsAlertsLiveChannel {
  id?: string;
  login?: string;
  displayName?: string;
  gameId?: string;
  gameName?: string;
  viewers?: number;
  dropsEnabled?: boolean;
}

export interface DropsAlertsRequirement {
  source?: string;
  watchTimeOnly?: boolean;
  requiredMinutes?: number;
  requiredSubs?: number;
  gameId?: string | null;
  gameName?: string | null;
  channels?: string[];
  channelCount?: number;
  startAt?: string | null;
  endAt?: string | null;
  campaignId?: string | null;
  campaignName?: string | null;
  repeat?: { everyHours?: number | null; times?: number | null } | null;
  categories?: Array<{ id?: string; name?: string }>;
  collection?: { chestSize?: number | null; completeAll?: boolean } | null;
  evolvesFrom?: { setId?: string; versionId?: string } | null;
  liveChannels?: DropsAlertsLiveChannel[];
  liveChannelsReadAt?: string | null;
}

export interface DropsAlertsBadge {
  setId: string;
  versionId: string;
  title?: string;
  description?: string;
  imageUrl1x?: string;
  imageUrl2x?: string;
  imageUrl4x?: string;
  firstSeenAt?: string | null;
  requirement?: DropsAlertsRequirement | null;
  liveChannels?: DropsAlertsLiveChannel[];
  liveChannelsReadAt?: string | null;
  webUrl?: string;
}

export interface DropsAlertsBadgesResponse {
  badges: DropsAlertsBadge[];
  refreshedAt: string | null;
  rateLimit?: {
    limit?: number;
    remaining?: number;
    resetAt?: string;
  };
}

export interface DropsAlertsFetchResult extends DropsAlertsBadgesResponse {
  etag: string | null;
  notModified: boolean;
}

export interface DropsAlertsFetchOptions {
  fetchImpl?: typeof fetch;
  apiKey?: string;
  etag?: string | null;
  cached?: DropsAlertsBadgesResponse | null;
  url?: string;
}

export interface SourceEvidence {
  source: string;
  observedAt: string;
  confidence: "confirmed" | "corroborated" | "candidate" | "unknown";
  note: string;
}

export interface CampaignLiveChannel extends DropsAlertsLiveChannel {
  isLiveAccordingToHelix: boolean | null;
}

export type CampaignEvolvesFrom = NonNullable<DropsAlertsRequirement["evolvesFrom"]>;
export type CampaignCollection = NonNullable<DropsAlertsRequirement["collection"]>;
export type CampaignRepeat = NonNullable<DropsAlertsRequirement["repeat"]>;

export type CandidateKind = "direct-watch" | "evolution" | "collection" | "unknown";

export interface CampaignCandidate {
  key: string;
  setId: string;
  versionId: string;
  badgeTitle: string;
  badgeDescription: string;
  campaignName: string | null;
  campaignId: string | null;
  status: "active" | "upcoming" | "ended" | "unknown";
  startAt: string | null;
  endAt: string | null;
  requiredMinutes: number | null;
  requiredSubs: number | null;
  watchTimeOnly: boolean | null;
  category: string | null;
  channelLogins: string[];
  channelCount: number | null;
  channelListComplete: boolean | null;
  liveChannels: CampaignLiveChannel[];
  candidateKind: CandidateKind;
  evolvesFrom: CampaignEvolvesFrom | null;
  collection: CampaignCollection | null;
  repeat: CampaignRepeat | null;
  caveats: string[];
  confidence: "candidate" | "unknown";
  reasons: string[];
  evidence: SourceEvidence[];
}

export interface CampaignGroup {
  campaignId: string;
  campaignName: string | null;
  badgeKeys: string[];
  badgeCount: number;
}

export type CampaignStatus = CampaignCandidate["status"];

export interface SyncSourceState {
  status: "ok" | "not-modified" | "unavailable" | "skipped";
  observedAt: string | null;
  refreshedAt: string | null;
  error: string | null;
}

export interface TrackerSnapshot {
  schemaVersion: 1;
  generatedAt: string;
  dataFreshness: "current" | "partial" | "stale" | "unavailable";
  staleSince: string | null;
  sourceRefreshAt: string | null;
  sources: {
    twitchGlobalBadges: SyncSourceState;
    dropsAlerts: SyncSourceState;
    twitchStreams: SyncSourceState;
  };
  twitchGlobalBadgeSets: TwitchBadgeSet[];
  campaigns: CampaignCandidate[];
  campaignGroups: CampaignGroup[];
  liveStreams: TwitchStream[];
  limitations: string[];
}

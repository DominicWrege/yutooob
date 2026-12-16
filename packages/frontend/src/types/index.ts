export interface NormalizedVideo {
  id: string;
  title: string;
  description: string | null;
  thumbnails: NormalizedThumbnail[];
  channel: NormalizedChannelSnippet;
  duration: number;
  viewCount: number | null;
  publishedAt: string | null;
  isLive: boolean;
  /** Present on the instance-popularity overview. */
  instanceViews?: number;
  /** Present on the per-account watch history feed. */
  watchedAt?: string;
}

export interface NormalizedThumbnail {
  url: string;
  width: number;
  height: number;
}

export interface NormalizedChannelSnippet {
  id: string;
  name: string;
  handle: string | null;
  thumbnails: NormalizedThumbnail[];
}

export interface NormalizedVideoDetails extends NormalizedVideo {
  keywords: string[];
  category: string | null;
  allowRatings: boolean;
  chapters: NormalizedVideoChapter[];
}

/** A creator or auto-generated chapter, positioned in seconds from the start. */
export interface NormalizedVideoChapter {
  title: string;
  start: number;
  end: number;
  /** The largest still YouTube supplies for the chapter, when it has one. */
  thumbnail: NormalizedThumbnail | null;
}

export interface NormalizedCommentAuthor {
  id: string | null;
  name: string;
  handle: string | null;
  thumbnails: NormalizedThumbnail[];
  isChannelOwner: boolean;
  isMember: boolean;
}

export interface NormalizedComment {
  id: string;
  author: NormalizedCommentAuthor;
  content: string;
  likeCount: number | null;
  replyCount: number | null;
  publishedAt: string | null;
  isPinned: boolean;
  isHearted: boolean;
}

export interface NormalizedShort {
  /** A short is a regular video, so it plays on the watch page. */
  id: string;
  title: string;
  thumbnails: NormalizedThumbnail[];
  viewCount: number | null;
}

export interface NormalizedPlaylist {
  id: string;
  title: string;
  thumbnails: NormalizedThumbnail[];
  videoCount: number | null;
  channel: NormalizedChannelSnippet;
}

export interface NormalizedPlaylistDetails extends NormalizedPlaylist {
  description: string | null;
  viewCount: number | null;
  lastUpdated: string | null;
}

export interface PaginatedResponse<T> {
  items: T[];
  continuation?: string | null;
  estimatedResults: number | null;
}

/** A playlist page: its header travels with every page of videos. */
export interface PlaylistPage extends PaginatedResponse<NormalizedVideo> {
  playlist: NormalizedPlaylistDetails;
}

/** How far the viewer got in a video, restored by the watch page on open. */
export interface WatchProgress {
  positionSeconds: number;
  durationSeconds: number;
  updatedAt: string;
}

export interface NormalizedChannel {
  id: string;
  name: string;
  handle: string | null;
  description: string | null;
  thumbnails: NormalizedThumbnail[];
  banner: NormalizedThumbnail[];
  subscriberCount: number | null;
  videoCount: number | null;
  hasShorts: boolean;
  hasPlaylists: boolean;
}

export interface Subscription {
  id: number;
  channelId: string;
  channelName: string;
  channelThumbnail: string | null;
  createdAt: string;
}

export interface AuthUser {
  id: number;
  username: string;
  email: string | null;
  name: string | null;
  groups: string[];
  createdAt: string;
}

/** A skippable SponsorBlock range, normalised by the backend. */
export interface SponsorSegment {
  uuid: string;
  category: string;
  /** Seconds from the start of the video. */
  start: number;
  end: number;
  votes: number;
  locked: boolean;
}

/** `GET /api/sponsorblock/:videoId`; the server caches the upstream fetch. */
export interface SponsorBlockResponse {
  segments: SponsorSegment[];
  /** When SponsorBlock last confirmed the list; null when never reached. */
  fetchedAt: string | null;
  /** The list is past its TTL and is being served while it revalidates. */
  stale: boolean;
}

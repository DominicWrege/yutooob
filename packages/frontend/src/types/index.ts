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
}

export interface PaginatedResponse<T> {
  items: T[];
  estimatedResults: number | null;
}

export interface AuthUser {
  id: number;
  username: string;
  email: string | null;
  name: string | null;
  groups: string[];
  createdAt: string;
}

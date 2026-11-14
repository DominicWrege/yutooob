import { api } from "@/lib/api";
import type {
  NormalizedChannel,
  NormalizedVideo,
  NormalizedVideoDetails,
  PaginatedResponse,
} from "@/types";

export function useYouTube() {
  async function search(
    query: string,
    continuation?: string,
  ): Promise<PaginatedResponse<NormalizedVideo>> {
    const params = new URLSearchParams({ q: query });
    if (continuation) params.set("continuation", continuation);
    return api.get(`/youtube/search?${params.toString()}`);
  }

  async function getVideo(id: string): Promise<NormalizedVideoDetails> {
    return api.get(`/youtube/video/${id}`);
  }

  async function getChannel(id: string): Promise<NormalizedChannel> {
    return api.get(`/youtube/channel/${encodeURIComponent(id)}`);
  }

  async function getChannelVideos(id: string): Promise<PaginatedResponse<NormalizedVideo>> {
    return api.get(`/youtube/channel/${encodeURIComponent(id)}/videos`);
  }

  return { search, getVideo, getChannel, getChannelVideos };
}

import { api } from "@/lib/api";
import type {
  NormalizedChannel,
  NormalizedComment,
  NormalizedVideo,
  NormalizedVideoDetails,
  PaginatedResponse,
} from "@/types";

export type CommentSort = "top" | "new";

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

  async function getComments(
    videoId: string,
    options: { continuation?: string; sort?: CommentSort } = {},
  ): Promise<PaginatedResponse<NormalizedComment>> {
    const params = new URLSearchParams();
    if (options.continuation) params.set("continuation", options.continuation);
    // Sort only affects the first page; a cursor already carries the order.
    if (options.sort) params.set("sort", options.sort);
    const query = params.size ? `?${params.toString()}` : "";
    return api.get(`/youtube/comments/${videoId}${query}`);
  }

  async function getChannel(id: string): Promise<NormalizedChannel> {
    return api.get(`/youtube/channel/${encodeURIComponent(id)}`);
  }

  async function getChannelVideos(
    id: string,
    continuation?: string,
  ): Promise<PaginatedResponse<NormalizedVideo>> {
    const params = new URLSearchParams();
    if (continuation) params.set("continuation", continuation);
    const query = params.size ? `?${params.toString()}` : "";
    return api.get(`/youtube/channel/${encodeURIComponent(id)}/videos${query}`);
  }

  return { search, getVideo, getComments, getChannel, getChannelVideos };
}

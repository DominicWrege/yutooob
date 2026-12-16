import { api } from "@/lib/api";
import type {
  NormalizedChannel,
  NormalizedComment,
  NormalizedPlaylist,
  NormalizedShort,
  NormalizedVideo,
  NormalizedVideoDetails,
  PaginatedResponse,
  PlaylistPage,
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

  /** Search-bar autocomplete suggestions for the text being typed. */
  async function getSearchSuggestions(query: string): Promise<string[]> {
    const params = new URLSearchParams({ q: query });
    const data = await api.get<{ suggestions: string[] }>(
      `/youtube/suggestions?${params.toString()}`,
    );
    return data.suggestions;
  }

  async function getVideo(id: string): Promise<NormalizedVideoDetails> {
    return api.get(`/youtube/video/${id}`);
  }

  /** Videos watched most often on this instance. */
  async function getPopular(): Promise<{ items: NormalizedVideo[] }> {
    return api.get("/popular");
  }

  /** The signed-in viewer's watch history, newest first. */
  async function getHistory(continuation?: string): Promise<PaginatedResponse<NormalizedVideo>> {
    const params = new URLSearchParams();
    if (continuation) params.set("continuation", continuation);
    const query = params.size ? `?${params.toString()}` : "";
    return api.get(`/history${query}`);
  }

  /** Watch-page recommendations: paged feed of videos YouTube suggests next. */
  async function getRelated(
    videoId: string,
    continuation?: string,
  ): Promise<PaginatedResponse<NormalizedVideo>> {
    const params = new URLSearchParams();
    if (continuation) params.set("continuation", continuation);
    const query = params.size ? `?${params.toString()}` : "";
    return api.get(`/youtube/related/${videoId}${query}`);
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

  async function getChannelShorts(
    id: string,
    continuation?: string,
  ): Promise<PaginatedResponse<NormalizedShort>> {
    const params = new URLSearchParams();
    if (continuation) params.set("continuation", continuation);
    const query = params.size ? `?${params.toString()}` : "";
    return api.get(`/youtube/channel/${encodeURIComponent(id)}/shorts${query}`);
  }

  async function getChannelPlaylists(
    id: string,
    continuation?: string,
  ): Promise<PaginatedResponse<NormalizedPlaylist>> {
    const params = new URLSearchParams();
    if (continuation) params.set("continuation", continuation);
    const query = params.size ? `?${params.toString()}` : "";
    return api.get(`/youtube/channel/${encodeURIComponent(id)}/playlists${query}`);
  }

  async function getPlaylist(id: string, continuation?: string): Promise<PlaylistPage> {
    const params = new URLSearchParams();
    if (continuation) params.set("continuation", continuation);
    const query = params.size ? `?${params.toString()}` : "";
    return api.get(`/youtube/playlist/${encodeURIComponent(id)}${query}`);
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

  return {
    search,
    getSearchSuggestions,
    getVideo,
    getPopular,
    getHistory,
    getRelated,
    getComments,
    getChannel,
    getChannelVideos,
    getChannelShorts,
    getChannelPlaylists,
    getPlaylist,
  };
}

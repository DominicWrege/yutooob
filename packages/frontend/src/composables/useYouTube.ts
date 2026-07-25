import { api } from "@/lib/api";
import type { NormalizedVideo, NormalizedVideoDetails, PaginatedResponse } from "@/types";

export function useYouTube() {
  async function search(query: string): Promise<PaginatedResponse<NormalizedVideo>> {
    return api.get(`/youtube/search?q=${encodeURIComponent(query)}`);
  }

  async function getVideo(id: string): Promise<NormalizedVideoDetails> {
    return api.get(`/youtube/video/${id}`);
  }

  return { search, getVideo };
}

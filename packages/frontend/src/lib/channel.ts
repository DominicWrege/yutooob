/**
 * A channel's video playlist: YouTube mirrors every `UC…` channel id into a
 * `UULF…` playlist holding that channel's long-form uploads in upload order.
 *
 * It is the queue a video click opens when the card it came from has no
 * playlist of its own — a channel's Videos tab, the subscription feed or a
 * search result. The watch page then marks the clicked video and walks the
 * channel with previous/next, and no playlist has to be created or cached on
 * our side.
 *
 * The all-uploads `UU…` playlist would be the obvious mirror, but it also holds
 * the channel's Shorts and past live streams, which the Videos tab never shows.
 * A queue built from it offered those as steps between ordinary videos, so the
 * long-form list is used instead.
 *
 * Returns `undefined` when the channel id cannot be mirrored (a video with no
 * channel, or a non-`UC` id), so the card links to the bare video.
 */
export function channelVideosPlaylistId(channelId: string | null | undefined): string | undefined {
  return channelId?.startsWith("UC") ? `UULF${channelId.slice(2)}` : undefined;
}

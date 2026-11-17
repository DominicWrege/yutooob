/**
 * A channel's uploads playlist: YouTube mirrors every `UC…` channel id into a
 * `UU…` playlist listing that channel's public uploads in upload order.
 *
 * It is the queue a video click opens when the card it came from has no
 * playlist of its own — a channel's Videos tab, the subscription feed or a
 * search result. The watch page then marks the clicked video and walks the
 * channel with previous/next, and no playlist has to be created or cached on
 * our side. Returns `undefined` when the channel id cannot be mirrored (a video
 * with no channel, or a non-`UC` id), so the card links to the bare video.
 */
export function channelUploadsPlaylistId(channelId: string | null | undefined): string | undefined {
  return channelId?.startsWith("UC") ? `UU${channelId.slice(2)}` : undefined;
}

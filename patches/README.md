# Patches

pnpm applies these through `patchedDependencies` in
[`pnpm-workspace.yaml`](../pnpm-workspace.yaml), so a plain `pnpm install`
reproduces the tree.

## `googlevideo@5.0.1.patch`

Upstream: [LuanRT/GoogleVideo](https://github.com/LuanRT/GoogleVideo) —
MIT License, Copyright (c) 2024 LuanRT. The patched files stay under that
license and keep their copyright notice; the patch text is Yutooob's.

**What it changes.** `SabrUmpProcessor` collects only *one* terminal result per
UMP chunk: `returnData` is overwritten, and the last part wins. That is wrong
for SABR readahead: YouTube sends a single response carrying several complete
segments (roughly 15 seconds' worth), and the parts that are not last are still
needed — the player either renders them or caches them for the next segment
requests. Dropping them makes the client ask the server again for bytes it has
already been given; contemporary servers do not resend a segment they already
delivered, so those requests come back as a policy-only response with no media,
and Shaka dies on the missing range.

The patch:

1. Adds `results: UmpTerminalResult[]`, pushing `{ result, mediaHeader }` for
   **every** terminal part instead of only the last.
2. Adds `takeResults()`, which the streaming adapter drains per chunk. The
   adapter uses the media header to tell an init/index segment from media and to
   compute the cache key of a segment it keeps but does not return.
3. Leaves `returnData` in place (last result) for API compatibility.
4. Slices the requested byte range only for **initialization** segments. The
   player's init/index request names a byte range describing the stream prefix;
   applying it to media segments that arrived in the same response truncates
   them and poisons the cache.

The TypeScript declarations for the changed class are patched alongside it.

Delete this patch and the app still builds, but SABR playback regresses to the
old single-segment behaviour — see the commit that introduced it
(`player: Keep every segment a SABR response carries`).

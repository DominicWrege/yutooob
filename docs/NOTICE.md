# Notices

Yutooob — a self-hosted YouTube frontend.
Copyright (C) 2026 foldu <foldu@protonmail.com>

Yutooob is dual-licensed under the Unlicense or the MIT License, at your
option. See [LICENSE](../LICENSE), [UNLICENSE](../UNLICENSE) and
[LICENSE-MIT](../LICENSE-MIT).

This file records the third-party works Yutooob is built on and, where source
code was taken rather than linked, which files derive from them. License texts
for everything bundled into the web app are generated at build time and served
at `/licenses.txt`.

## Source derived from other projects

### kira — https://github.com/LuanRT/kira

MIT License — Copyright (c) 2025 LuanRT

kira is the official YouTube.js demo frontend. Yutooob's SABR playback stack
began as a port of it and has since been substantially reworked:

| File | Derived from | Changes |
| --- | --- | --- |
| `packages/frontend/src/streaming/ShakaPlayerAdapter.ts` | `src/streaming/ShakaPlayerAdapter.ts` | Drains every segment a UMP response carries, caches SABR segments, distinguishes init/index from media requests, rejects partial cache entries, reports PO-token rejection and playback statistics. |
| `packages/frontend/src/utils/helpers.ts` | `src/utils/helpers.ts` | Trimmed to the helpers this app uses (`checkExtension`, `asMap`, `headersToGenericObject`, `makeResponse`, `createRecoverableError`, `getInjectedProxyFunction`). |
| `packages/frontend/src/composables/useInnertube.ts` | `src/App.vue`, `src/utils/helpers.ts` | `Platform.shim.eval` override and `__headers` serialisation; rewired to a same-origin proxy with buffered request bodies. |
| `packages/backend/src/routes/proxy.ts` | `proxy/deno.ts` | Reimplemented on `node:https` with redirect handling and an explicit upstream header budget; implements the same `__host`/`__headers` protocol. |

The MIT terms covering that code:

```
MIT License

Copyright (c) 2025 LuanRT

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### googlevideo — https://github.com/LuanRT/GoogleVideo

MIT License — Copyright (c) 2024 LuanRT

Yutooob ships a modified copy of `googlevideo@5.0.1`. The patch is
[`patches/googlevideo@5.0.1.patch`](../patches/googlevideo@5.0.1.patch) and is
applied by pnpm's `patchedDependencies`; see
[`patches/README.md`](../patches/README.md). The patched files remain under the
MIT license above and keep their copyright notice.

## Prior art

Yutooob's SABR and PO-token handling was written after reading how other
projects in this space solve the same problems, notably
[Invidious](https://github.com/iv-org/invidious) and
[Invidious Companion](https://github.com/iv-org/invidious-companion) (both
AGPL-3.0). Neither contributes code to this repository: comparing the current
trees line by line found no shared source, and the architecture differs — the
player here is client-side TypeScript over `googlevideo`'s
`SabrStreamingAdapter`, not a server-side implementation with its own UMP
parser.

What was taken from them is knowledge of the protocol, not expression: which
segment a request should ask for, what a policy-only SABR response means, and
how a PO token is bound to a video. Those are methods and facts, and both
projects derive them from the same observed protocol and the same MIT
libraries (`youtubei.js`, `googlevideo`, `BgUtils`). Working from them creates
no obligation — reading code is not copying it — and none of their expression is
distributed here.

## Runtime dependencies

Everything else is linked, not copied. The notable ones:

| Package | License | Role |
| --- | --- | --- |
| [youtubei.js](https://github.com/LuanRT/YouTube.js) | MIT | InnerTube client (search, video info, continuations) |
| [googlevideo](https://github.com/LuanRT/GoogleVideo) | MIT (modified) | SABR/UMP streaming adapter and segment cache |
| [Shaka Player](https://github.com/shaka-project/shaka-player) | Apache-2.0 | Media playback engine |
| [bgutils-js](https://github.com/LuanRT/BgUtils) | MIT | BotGuard VM host for PO token minting |
| [Hono](https://github.com/honojs/hono) | MIT | Backend HTTP framework |
| [Vue](https://github.com/vuejs/core) / [Vue Router](https://github.com/vuejs/router) / [Pinia](https://github.com/vuejs/pinia) | MIT | Frontend framework, routing, state |
| [Reka UI](https://github.com/unovue/reka-ui) / [shadcn-vue](https://github.com/unovue/shadcn-vue) | MIT | Accessible component primitives and theme |
| [Tailwind CSS](https://github.com/tailwindlabs/tailwindcss) | MIT | Styling |

YouTube is a trademark of Google LLC. Yutooob is not affiliated with, endorsed
by, or sponsored by YouTube or Google.

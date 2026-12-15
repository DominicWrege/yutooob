<script setup lang="ts">
import { useTemplateRef } from "vue";
import { ExternalLink } from "@lucide/vue";
import { BUILD_INFO } from "@/buildInfo";
import OverlayCloseButton from "@/components/layout/OverlayCloseButton.vue";
import { useDocumentTitle } from "@/composables/useDocumentTitle";
import { useLeaveOnOutsideClick } from "@/composables/useLeaveOnOutsideClick";

useDocumentTitle("About");
const content = useTemplateRef<HTMLElement>("content");
useLeaveOnOutsideClick(content);

/** Where the licences and the source live; the page must work when signed out. */
const sourceUrl = "https://lab.home.5kw.li/foldu/yutooob";

interface Credit {
  name: string;
  role: string;
  licence: string;
  href: string;
}

/**
 * Attribution, not an exhaustive dependency list — the full licence texts of
 * everything compiled into this bundle are generated into `/licenses.txt` at
 * build time (see `packages/frontend/build/thirdPartyLicenses.ts`).
 */
const credits: Credit[] = [
  {
    name: "SponsorBlock",
    role: "Crowd-sourced skip segments; this server fetches and caches them, the browser never asks",
    licence: "CC BY-NC-SA 4.0 (data)",
    href: "https://sponsor.ajay.app",
  },
  {
    name: "kira",
    role: "YouTube.js demo frontend; this player's adapter started as a port of it",
    licence: "MIT",
    href: "https://github.com/LuanRT/kira",
  },
  {
    name: "YouTube.js",
    role: "InnerTube client for search, video info and continuations",
    licence: "MIT",
    href: "https://github.com/LuanRT/YouTube.js",
  },
  {
    name: "googlevideo",
    role: "SABR/UMP streaming, with a local patch",
    licence: "MIT",
    href: "https://github.com/LuanRT/GoogleVideo",
  },
  {
    name: "Shaka Player",
    role: "Media playback engine",
    licence: "Apache-2.0",
    href: "https://github.com/shaka-project/shaka-player",
  },
  {
    name: "BgUtils",
    role: "BotGuard host used to mint PO tokens",
    licence: "MIT",
    href: "https://github.com/LuanRT/BgUtils",
  },
  {
    name: "Vue, Pinia, Vue Router",
    role: "Frontend framework, state and routing",
    licence: "MIT",
    href: "https://vuejs.org",
  },
  {
    name: "Tailwind CSS, shadcn-vue, Reka UI",
    role: "Styling and accessible component primitives",
    licence: "MIT",
    href: "https://ui.shadcn.com",
  },
];
</script>

<template>
  <div
    class="fixed inset-x-0 top-28 bottom-0 sm:top-16 z-40 overflow-y-auto bg-black/50 p-4 sm:p-6"
    data-testid="about-backdrop"
  >
    <div class="flex min-h-full items-center justify-center">
      <div
        ref="content"
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-title"
        class="relative w-full max-w-3xl rounded-xl border bg-background px-6 py-8 shadow-2xl sm:px-8"
      >
        <OverlayCloseButton />
        <h1 id="about-title" class="text-3xl font-bold tracking-tight">About Yutooob</h1>
        <p class="mt-3 text-muted-foreground">
          A self-hosted YouTube frontend. It reaches YouTube through this server and plays video
          over YouTube's own SABR streaming protocol with Shaka Player — no ads, no tracking, and a
          feed made of the channels you asked for.
        </p>

        <section class="mt-10">
          <h2 class="text-lg font-semibold">This build</h2>
          <dl class="mt-3 grid grid-cols-[6rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt class="text-muted-foreground">Version</dt>
            <dd class="font-mono">{{ BUILD_INFO.version }}</dd>
            <dt class="text-muted-foreground">Commit</dt>
            <dd class="font-mono">{{ BUILD_INFO.commit }}</dd>
          </dl>
        </section>

        <section class="mt-10">
          <h2 class="text-lg font-semibold">Licence</h2>
          <p class="mt-3 text-sm leading-relaxed text-muted-foreground">
            Yutooob is dual-licensed, at your option, under the
            <a
              :href="`${sourceUrl}/-/blob/master/UNLICENSE`"
              class="text-foreground underline underline-offset-4"
              target="_blank"
              rel="noreferrer noopener"
              >Unlicense</a
            >
            or the
            <a
              :href="`${sourceUrl}/-/blob/master/LICENSE-MIT`"
              class="text-foreground underline underline-offset-4"
              target="_blank"
              rel="noreferrer noopener"
              >MIT License</a
            >. That covers this application; the bundled dependencies keep their own licences, and
            their texts are generated into
            <a href="/licenses.txt" class="text-foreground underline underline-offset-4"
              >/licenses.txt</a
            >
            at build time.
          </p>
        </section>

        <section class="mt-10">
          <h2 class="text-lg font-semibold">Credits</h2>
          <p class="mt-3 text-sm text-muted-foreground">
            Yutooob is mostly other people's work, put together.
          </p>
          <ul class="mt-4 divide-y overflow-hidden rounded-xl border text-sm">
            <li
              v-for="credit in credits"
              :key="credit.name"
              class="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
            >
              <div class="min-w-0">
                <a
                  :href="credit.href"
                  target="_blank"
                  rel="noreferrer noopener"
                  class="inline-flex items-center gap-1 font-medium hover:underline"
                >
                  {{ credit.name }}
                  <ExternalLink :size="12" class="text-muted-foreground" />
                </a>
                <span class="mt-0.5 block text-muted-foreground">{{ credit.role }}</span>
              </div>
              <span class="shrink-0 font-mono text-xs text-muted-foreground">{{
                credit.licence
              }}</span>
            </li>
          </ul>
          <p class="mt-4 text-xs leading-relaxed text-muted-foreground">
            SponsorBlock's API and database are licensed CC BY-NC-SA 4.0 by their authors,
            separately from SponsorBlock's own code. Segment data is fetched by this instance's
            server, cached and served to its viewers, and credited here. The NonCommercial clause
            matters if an instance is ever run commercially.
          </p>
        </section>

        <section class="mt-10">
          <h2 class="text-lg font-semibold">Not affiliated with YouTube</h2>
          <p class="mt-3 text-sm leading-relaxed text-muted-foreground">
            YouTube is a trademark of Google LLC. Yutooob is not affiliated with, endorsed by or
            sponsored by YouTube or Google. An instance accesses YouTube on its operator's behalf,
            and YouTube's Terms of Service apply to that use.
          </p>
        </section>

        <footer
          class="mt-12 flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-6 text-sm text-muted-foreground"
        >
          <a :href="sourceUrl" target="_blank" rel="noreferrer noopener" class="hover:underline"
            >Source</a
          >
          <a href="/licenses.txt" class="hover:underline">Third-party licences</a>
          <RouterLink to="/" class="hover:underline">Back to Yutooob</RouterLink>
        </footer>
      </div>
    </div>
  </div>
</template>

#!/usr/bin/env node
/**
 * Measure how long the watch page takes to show the first video frame.
 *
 * Run against a dev or production server, e.g.:
 *   pnpm benchmark:watch -- --url http://localhost:5173 --runs 5
 *
 * Each run uses a fresh browser context (no cache or storage), navigates to
 * `/watch?v=<video>`, and waits for the video element's `loadeddata` event.
 * A warm-up request and page load run first so backend caches and the dev
 * server's dependency optimizer are not part of the measured runs.
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";

import { chromium } from "playwright";

const DEFAULT_VIDEO = "J2aJlb-bmuM";
const DEFAULT_URL = "http://localhost:5173";

function parseArgs(argv) {
  const options = {
    url: DEFAULT_URL,
    video: DEFAULT_VIDEO,
    runs: 5,
    warmup: 1,
    timeout: 60_000,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") continue;
    const value = argv[index + 1];
    if (arg === "--url" && value) {
      options.url = value;
      index += 1;
    } else if (arg === "--video" && value) {
      options.video = value;
      index += 1;
    } else if (arg === "--runs" && value) {
      options.runs = Number.parseInt(value, 10);
      index += 1;
    } else if (arg === "--warmup" && value) {
      options.warmup = Number.parseInt(value, 10);
      index += 1;
    } else if (arg === "--timeout" && value) {
      options.timeout = Number.parseInt(value, 10);
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!Number.isFinite(options.runs) || options.runs < 1) {
    throw new Error("--runs must be a positive integer");
  }
  if (!Number.isFinite(options.warmup) || options.warmup < 0) {
    throw new Error("--warmup must be a non-negative integer");
  }
  options.url = options.url.replace(/\/+$/, "");
  return options;
}

function executablePath() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const nixChromium = `${homedir()}/.nix-profile/bin/chromium`;
  return existsSync(nixChromium) ? nixChromium : undefined;
}

async function warmBackend(baseUrl, videoId) {
  try {
    await Promise.all([
      fetch(`${baseUrl}/api/youtube/video/${encodeURIComponent(videoId)}`),
      fetch(`${baseUrl}/api/youtube/po-token/${encodeURIComponent(videoId)}`),
    ]);
  } catch {
    // The page load below will surface a real connection failure if needed.
  }
}

async function measureRun(browser, baseUrl, videoId, timeout) {
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    await page.addInitScript(() => {
      const marks = (window.__watchStartupMarks = {});
      const record = (name) => {
        if (marks[name] === undefined) marks[name] = Math.round(performance.now());
      };

      for (const event of ["loadedmetadata", "loadeddata", "canplay", "playing"]) {
        document.addEventListener(
          event,
          (detail) => {
            if (detail.target instanceof HTMLVideoElement) record(event);
          },
          true,
        );
      }

      const scan = () => {
        const video =
          document.querySelector("#player-container video") ?? document.querySelector("video");
        if (video) record("videoAttached");
      };
      new MutationObserver(scan).observe(document, { childList: true, subtree: true });
      scan();
    });

    await page.goto(`${baseUrl}/watch?v=${encodeURIComponent(videoId)}`, {
      waitUntil: "domcontentloaded",
    });
    await page.waitForFunction(() => window.__watchStartupMarks?.loadeddata !== undefined, {
      timeout,
    });

    const marks = await page.evaluate(() => window.__watchStartupMarks);
    const error = await page.evaluate(() => {
      const overlay = document.querySelector('[data-testid="player-error-overlay"]');
      return overlay?.textContent?.trim() ?? null;
    });
    if (error) throw new Error(`Playback error overlay appeared: ${error.slice(0, 200)}`);
    return marks;
  } finally {
    await context.close();
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[middle - 1] + sorted[middle]) / 2)
    : sorted[middle];
}

function formatMs(value) {
  return value === undefined ? "-" : `${value}ms`;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const browser = await chromium.launch({
    executablePath: executablePath(),
    headless: true,
    ...(process.env.CI ? { args: ["--no-sandbox", "--disable-dev-shm-usage"] } : {}),
  });

  try {
    await warmBackend(options.url, options.video);

    for (let index = 0; index < options.warmup; index += 1) {
      await measureRun(browser, options.url, options.video, options.timeout);
    }

    const runs = [];
    for (let index = 0; index < options.runs; index += 1) {
      runs.push(await measureRun(browser, options.url, options.video, options.timeout));
    }

    console.log(`URL: ${options.url}`);
    console.log(`Video: ${options.video}`);
    console.log(`Runs: ${runs.length} (warm-up runs discarded: ${options.warmup})`);
    console.log("");
    console.log("run | attached | metadata | first frame | canplay | playing");
    console.log("----|----------|----------|-------------|---------|--------");
    runs.forEach((marks, index) => {
      console.log(
        [
          String(index + 1).padStart(3),
          formatMs(marks.videoAttached).padStart(8),
          formatMs(marks.loadedmetadata).padStart(9),
          formatMs(marks.loadeddata).padStart(11),
          formatMs(marks.canplay).padStart(8),
          formatMs(marks.playing).padStart(8),
        ].join(" | "),
      );
    });

    const firstFrame = runs
      .map((marks) => marks.loadeddata)
      .filter((value) => value !== undefined);
    const metadata = runs
      .map((marks) => marks.loadedmetadata)
      .filter((value) => value !== undefined);

    console.log("");
    console.log(`median first frame: ${median(firstFrame)}ms`);
    console.log(`median metadata: ${median(metadata)}ms`);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});

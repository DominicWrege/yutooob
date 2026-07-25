import { Innertube, UniversalCache } from "youtubei.js";

let innertube: Innertube | null = null;

export async function getInnertube(): Promise<Innertube> {
  if (!innertube) {
    innertube = await Innertube.create({
      generate_session_locally: true,
      enable_session_cache: true,
      cache: new UniversalCache(false), // false = in-memory only; swap for persistent later
    });
  }
  return innertube;
}

/** Reset the singleton (useful if the session expires). */
export function resetInnertube(): void {
  innertube = null;
}

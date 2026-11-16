import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { HttpError } from "../lib/errors.js";
import { logger } from "../lib/logger.js";
import { settingsBodySchema } from "../lib/settings.js";
import { requireAuth, type AppEnv } from "../middleware/auth.js";
import { getUserSettings, saveUserSettings } from "../services/settings.js";

/**
 * Per-user preferences. Anonymous viewers keep theirs in `localStorage` and
 * never call this endpoint; signing in moves the document here so it follows
 * the account instead of the browser.
 */
const settings = new Hono<AppEnv>();

settings.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json({ error: err.code, message: err.message }, err.status);
  }
  logger.error({ err }, "settings request failed");
  return c.json({ error: "Internal Server Error", message: "Something went wrong" }, 500);
});

settings.use("*", requireAuth);

// GET /api/settings — the account's preferences, or the defaults.
settings.get("/", async (c) => {
  return c.json({ settings: await getUserSettings(c.get("userId")) });
});

// PUT /api/settings — replace the preferences. Settings are read as a whole,
// so a partial merge would make two open tabs fight over fields.
settings.put("/", zValidator("json", settingsBodySchema), async (c) => {
  const saved = await saveUserSettings(c.get("userId"), c.req.valid("json"));
  return c.json({ settings: saved });
});

export { settings };

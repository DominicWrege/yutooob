import { Hono } from "hono";
import { listPopularVideos } from "../services/popularVideos.js";

const popular = new Hono();

// GET /api/popular — what this instance's visitors have been watching.
popular.get("/", async (c) => {
  return c.json({ items: await listPopularVideos() });
});

export { popular };

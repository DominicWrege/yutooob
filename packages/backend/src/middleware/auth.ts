import type { MiddlewareHandler } from "hono";
import { config } from "../config.js";
import { HttpError } from "../lib/errors.js";
import { readSession } from "../lib/session.js";
import { ensureLocalUser } from "../services/users.js";

export interface AuthVariables {
  userId: number;
  username: string;
}

export type AppEnv = { Variables: AuthVariables };

/** Reject requests without a valid session cookie. */
export const requireAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (config.local) {
    const user = await ensureLocalUser();
    c.set("userId", user.id);
    c.set("username", user.username);
    await next();
    return;
  }

  const session = await readSession(c);
  if (!session) {
    throw new HttpError(401, "Unauthorized", "Sign in required");
  }

  const userId = Number(session.sub);
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new HttpError(401, "Unauthorized", "Invalid session subject");
  }

  c.set("userId", userId);
  c.set("username", session.username);
  await next();
};

/** Attach the user when a session cookie is present, otherwise continue. */
export const optionalAuth: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (config.local) {
    const user = await ensureLocalUser();
    c.set("userId", user.id);
    c.set("username", user.username);
    await next();
    return;
  }

  const session = await readSession(c);
  if (session) {
    const userId = Number(session.sub);
    if (Number.isInteger(userId) && userId > 0) {
      c.set("userId", userId);
      c.set("username", session.username);
    }
  }
  await next();
};

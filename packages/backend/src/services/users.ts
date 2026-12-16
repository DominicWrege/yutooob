import { and, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { users, type UserRow } from "../db/schema.js";
import type { OidcIdentity } from "../lib/oidc.js";

export interface PublicUser {
  id: number;
  username: string;
  email: string | null;
  name: string | null;
  groups: string[];
  createdAt: string;
}

function parseGroups(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter((g): g is string => typeof g === "string") : [];
  } catch {
    return [];
  }
}

export function toPublicUser(row: UserRow): PublicUser {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    name: row.name,
    groups: parseGroups(row.groups),
    createdAt: row.createdAt,
  };
}

function displayName(identity: OidcIdentity): string {
  const fromEmail = identity.email?.split("@")[0];
  return identity.username ?? fromEmail ?? `user-${identity.subject.slice(0, 8)}`;
}

const LOCAL_ISSUER = "local";
const LOCAL_SUBJECT = "desktop";

let localUserPromise: Promise<UserRow> | null = null;

async function findOrCreateLocalUser(): Promise<UserRow> {
  const [existing] = await db
    .select()
    .from(users)
    .where(and(eq(users.issuer, LOCAL_ISSUER), eq(users.subject, LOCAL_SUBJECT)))
    .limit(1);
  if (existing) return existing;

  const now = new Date().toISOString();
  await db
    .insert(users)
    .values({
      issuer: LOCAL_ISSUER,
      subject: LOCAL_SUBJECT,
      email: null,
      username: "local",
      name: "Local user",
      groups: "[]",
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    })
    .onConflictDoNothing();

  const [created] = await db
    .select()
    .from(users)
    .where(and(eq(users.issuer, LOCAL_ISSUER), eq(users.subject, LOCAL_SUBJECT)))
    .limit(1);
  if (!created) throw new Error("Could not create the local desktop user");
  return created;
}

/**
 * The single local account used by the desktop build. It is cached for the
 * lifetime of the process, and the insert is idempotent if two requests race.
 */
export function ensureLocalUser(): Promise<UserRow> {
  localUserPromise ??= findOrCreateLocalUser().catch((err) => {
    localUserPromise = null;
    throw err;
  });
  return localUserPromise;
}

/** Create or refresh the local mirror of an Authelia user. */
export async function upsertUser(identity: OidcIdentity): Promise<UserRow> {
  const now = new Date().toISOString();
  const groups = JSON.stringify(identity.groups);

  const [existing] = await db
    .select()
    .from(users)
    .where(and(eq(users.issuer, identity.issuer), eq(users.subject, identity.subject)))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(users)
      .set({
        email: identity.email ?? existing.email,
        username: displayName(identity),
        name: identity.name ?? null,
        groups,
        updatedAt: now,
        lastLoginAt: now,
      })
      .where(eq(users.id, existing.id))
      .returning();
    return updated;
  }

  const [created] = await db
    .insert(users)
    .values({
      issuer: identity.issuer,
      subject: identity.subject,
      email: identity.email ?? null,
      username: displayName(identity),
      name: identity.name ?? null,
      groups,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    })
    .returning();
  return created;
}

export async function findUserById(id: number): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

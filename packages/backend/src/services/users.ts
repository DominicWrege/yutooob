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

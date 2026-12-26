import "server-only";
import { randomUUID } from "node:crypto";
import { discoverAuthorWorks, type MergedWork } from "./catalog";
import { sql } from "./db";
import { normalizePerson } from "./normalize";

export const MAX_AUTHORS_PER_SCAN = 8;
const SCAN_LIMIT = 5;
const SCAN_WINDOW_MS = 60 * 60 * 1000;
const CACHE_MS = 12 * 60 * 60 * 1000;

export async function assertScanAllowed(actor: string): Promise<void> {
  const since = new Date(Date.now() - SCAN_WINDOW_MS).toISOString();
  const rows = await sql<{ n: string }>(
    "select count(*)::text as n from scan_events where actor = $1 and created_at > $2",
    [actor, since],
  );
  if (Number(rows[0]?.n || 0) >= SCAN_LIMIT) {
    throw new Error("Scan limit reached. Try again in a little while.");
  }
  await sql("insert into scan_events (id, actor) values ($1, $2)", [randomUUID(), actor]);
}

export function capAuthors<T>(authors: T[]): T[] {
  return authors.slice(0, MAX_AUTHORS_PER_SCAN);
}

export async function cachedDiscover(author: string): Promise<MergedWork[]> {
  const key = normalizePerson(author);
  const rows = await sql<{ payload: MergedWork[] | string; fetched_at: string | Date }>(
    "select payload, fetched_at from catalog_cache where author_key = $1",
    [key],
  );
  const row = rows[0];
  if (row && Date.now() - new Date(row.fetched_at).getTime() < CACHE_MS) {
    return typeof row.payload === "string" ? (JSON.parse(row.payload) as MergedWork[]) : row.payload;
  }
  const works = await discoverAuthorWorks(author);
  await sql(
    `insert into catalog_cache (author_key, payload, fetched_at)
     values ($1, $2::jsonb, now())
     on conflict (author_key) do update set payload = excluded.payload, fetched_at = now()`,
    [key, JSON.stringify(works)],
  );
  return works;
}

import "server-only";
import { randomUUID } from "node:crypto";
import { isFutureRelease, isUpcomingOrNew } from "./catalog";
import { assertScanAllowed, cachedDiscover, capAuthors } from "./scan-guard";
import { sql } from "./db";
import { resolveLanguage } from "./catalog-filter";
import { languageLabel, normalizeTitle, workKey } from "./normalize";
import { SAMPLE_AUTHORS, SAMPLE_READ_BOOKS } from "./sample";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export type ShelfAuthor = {
  id: string;
  name: string;
  active: boolean;
  lastCheckedAt: string | null;
  addedAt: string;
  booksReadCount: number;
  unreadCount: number;
};

export type ShelfBook = {
  workKey: string;
  title: string;
  author: string;
  publishedDate: string | null;
  publishedYear: number | null;
  language: string | null;
  isbn: string | null;
  coverUrls: string[];
  description: string | null;
  sources: string[];
  wishlist: boolean;
  dismissed: boolean;
  isNew: boolean;
  isUpcoming: boolean;
  isFuture: boolean;
  libbyUrl: string;
  preorderUrl: string | null;
};

export type ReadBook = {
  id: string;
  title: string;
  author: string;
  source: string | null;
  dateAdded: string;
};

export type ShelfPayload = {
  viewer: { name: string; email: string };
  language: string;
  languages: Array<{ code: string; label: string }>;
  authors: ShelfAuthor[];
  books: ShelfBook[];
  readBooks: ReadBook[];
  radar: {
    lastCheckedAt: string | null;
    nextCheckAt: string | null;
    lastCheckNewCount: number;
    lastCheckStatus: string | null;
    status: string;
    progress: { pct: number; text: string } | null;
    due: boolean;
    newKeys: string[];
  };
};

type ShelfRow = {
  user_id: string;
  language: string;
  last_checked_at: string | Date | null;
  next_check_at: string | Date | null;
  last_check_new_count: number;
  last_check_status: string | null;
  radar_status: string;
  radar_progress: { pct?: number; text?: string } | string | null;
};

function iso(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  return new Date(value).toISOString();
}

function libbyUrl(title: string, author: string): string {
  return `https://libbyapp.com/search/locate/search/query-${encodeURIComponent(`${title} ${author}`)}/page-1`;
}

export async function ensureShelf(userId: string): Promise<ShelfRow> {
  await sql(
    `insert into shelves (user_id) values ($1)
     on conflict (user_id) do nothing`,
    [userId],
  );
  const rows = await sql<ShelfRow>("select * from shelves where user_id = $1", [userId]);
  return rows[0];
}

async function readSet(userId: string): Promise<Set<string>> {
  const rows = await sql<{ normalized_title: string; author: string }>(
    "select normalized_title, author from read_books where user_id = $1",
    [userId],
  );
  return new Set(rows.map((row) => `${row.author.toLowerCase()}::${row.normalized_title}`));
}

function isRead(read: Set<string>, title: string, author: string): boolean {
  const norm = normalizeTitle(title);
  if (read.has(`${author.toLowerCase()}::${norm}`)) return true;
  for (const key of read) {
    const [readAuthor, readTitle] = key.split("::");
    if (readTitle === norm && (readAuthor.includes(author.toLowerCase()) || author.toLowerCase().includes(readAuthor))) {
      return true;
    }
  }
  return false;
}

export async function getShelf(
  userId: string,
  viewer: { name: string; email: string },
): Promise<ShelfPayload> {
  const shelf = await ensureShelf(userId);
  const authors = await sql<{
    id: string;
    name: string;
    active: boolean;
    last_checked_at: string | Date | null;
    added_at: string | Date;
  }>("select id, name, active, last_checked_at, added_at from authors where user_id = $1 order by added_at asc", [userId]);
  const readBooks = await sql<{
    id: string;
    title: string;
    author: string;
    source: string | null;
    date_added: string | Date;
  }>("select id, title, author, source, date_added from read_books where user_id = $1 order by date_added desc", [userId]);
  const catalog = await sql<{
    work_key: string;
    title: string;
    author: string;
    published_date: string | null;
    published_year: number | null;
    language: string | null;
    isbn: string | null;
    cover_urls: string[] | string;
    description: string | null;
    sources: string[] | string;
  }>("select * from catalog_books where user_id = $1", [userId]);
  const flags = await sql<{ work_key: string; wishlist: boolean; dismissed: boolean }>(
    "select work_key, wishlist, dismissed from book_flags where user_id = $1",
    [userId],
  );
  const latestCheck = await sql<{ id: string }>(
    "select id from radar_checks where user_id = $1 and status = 'complete' order by finished_at desc nulls last limit 1",
    [userId],
  );
  const newRows = latestCheck[0]
    ? await sql<{ work_key: string }>(
        "select work_key from radar_new_books where user_id = $1 and check_id = $2",
        [userId, latestCheck[0].id],
      )
    : [];
  const newKeys = new Set(newRows.map((row) => row.work_key));
  const flagMap = new Map(flags.map((row) => [row.work_key, row]));
  const reads = await readSet(userId);
  const languagePref = shelf.language || "en";

  const books: ShelfBook[] = catalog
    .map((row) => {
      const coverUrls = Array.isArray(row.cover_urls)
        ? row.cover_urls
        : typeof row.cover_urls === "string"
          ? (JSON.parse(row.cover_urls) as string[])
          : [];
      const sources = Array.isArray(row.sources)
        ? row.sources
        : typeof row.sources === "string"
          ? (JSON.parse(row.sources) as string[])
          : [];
      const flag = flagMap.get(row.work_key);
      return {
        workKey: row.work_key,
        title: row.title,
        author: row.author,
        publishedDate: row.published_date,
        publishedYear: row.published_year,
        language: resolveLanguage({ title: row.title, language: row.language, isbn: row.isbn }),
        isbn: row.isbn,
        coverUrls,
        description: row.description,
        sources,
        wishlist: Boolean(flag?.wishlist),
        dismissed: Boolean(flag?.dismissed),
        isNew: newKeys.has(row.work_key),
        isUpcoming: isUpcomingOrNew({ publishedYear: row.published_year, publishedDate: row.published_date }),
        isFuture: isFutureRelease({ publishedDate: row.published_date }),
        libbyUrl: libbyUrl(row.title, row.author),
        preorderUrl: isFutureRelease({ publishedDate: row.published_date })
          ? `https://books.apple.com/us/search?term=${encodeURIComponent(`${row.title} ${row.author}`)}`
          : null,
      };
    })
    .filter((book) => !isRead(reads, book.title, book.author));

  const languageCounts = new Map<string, number>();
  for (const book of books) {
    const code = book.language || "en";
    languageCounts.set(code, (languageCounts.get(code) || 0) + 1);
  }
  const languages = [...languageCounts.entries()]
    .sort((a, b) => (a[0] === "en" ? -1 : b[0] === "en" ? 1 : a[0].localeCompare(b[0])))
    .map(([code]) => ({ code, label: languageLabel(code) }));

  const visibleBooks =
    languagePref === "all"
      ? books
      : books.filter((book) => (book.language || "en") === languagePref);
  const visibleNewCount = visibleBooks.filter((book) => book.isNew && !book.dismissed).length;
  const lastCheckStatus =
    shelf.last_checked_at && shelf.last_check_status?.includes("new since last check")
      ? visibleNewCount === 0
        ? "All caught up — no new books this week"
        : `${visibleNewCount} new since last check`
      : shelf.last_check_status;

  const authorPayload: ShelfAuthor[] = authors.map((author) => ({
    id: author.id,
    name: author.name,
    active: author.active,
    lastCheckedAt: iso(author.last_checked_at),
    addedAt: iso(author.added_at) || new Date().toISOString(),
    booksReadCount: readBooks.filter((book) => book.author.toLowerCase() === author.name.toLowerCase()).length,
    unreadCount: visibleBooks.filter(
      (book) => book.author.toLowerCase() === author.name.toLowerCase() && !book.dismissed,
    ).length,
  }));

  const progressRaw = shelf.radar_progress;
  const progress =
    progressRaw && typeof progressRaw === "object"
      ? { pct: Number(progressRaw.pct || 0), text: String(progressRaw.text || "") }
      : typeof progressRaw === "string"
        ? (JSON.parse(progressRaw) as { pct: number; text: string })
        : null;

  const nextCheckAt = iso(shelf.next_check_at);
  const due =
    authors.some((author) => author.active) &&
    shelf.radar_status !== "running" &&
    (!shelf.last_checked_at || (nextCheckAt !== null && new Date(nextCheckAt).getTime() <= Date.now()));

  return {
    viewer: { name: viewer.name, email: viewer.email },
    language: languagePref,
    languages,
    authors: authorPayload,
    books: visibleBooks,
    readBooks: readBooks.map((book) => ({
      id: book.id,
      title: book.title,
      author: book.author,
      source: book.source,
      dateAdded: iso(book.date_added) || "",
    })),
    radar: {
      lastCheckedAt: iso(shelf.last_checked_at),
      nextCheckAt,
      lastCheckNewCount: visibleNewCount,
      lastCheckStatus,
      status: shelf.radar_status,
      progress,
      due,
      newKeys: [...newKeys],
    },
  };
}

export async function addAuthor(userId: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Author name is required.");
  await ensureShelf(userId);
  await sql(
    `insert into authors (id, user_id, name) values ($1, $2, $3)
     on conflict (user_id, name) do nothing`,
    [randomUUID(), userId, trimmed],
  );
  await sql("update shelves set next_check_at = now(), updated_at = now() where user_id = $1", [userId]);
}

export async function setAuthorActive(userId: string, id: string, active: boolean): Promise<void> {
  await sql("update authors set active = $1 where user_id = $2 and id = $3", [active, userId, id]);
}

export async function removeAuthor(userId: string, id: string): Promise<void> {
  const rows = await sql<{ name: string }>("select name from authors where user_id = $1 and id = $2", [userId, id]);
  if (!rows[0]) return;
  await sql("delete from authors where user_id = $1 and id = $2", [userId, id]);
  await sql("delete from catalog_books where user_id = $1 and lower(author) = lower($2)", [userId, rows[0].name]);
}

export async function addReadBook(
  userId: string,
  title: string,
  author: string,
  source = "Manual",
  isbn?: string,
): Promise<void> {
  const trimmedTitle = title.trim();
  const trimmedAuthor = author.trim();
  if (!trimmedTitle) throw new Error("Book title is required.");
  await ensureShelf(userId);
  const normalized = normalizeTitle(trimmedTitle);
  const existing = await sql(
    "select id from read_books where user_id = $1 and normalized_title = $2 and lower(author) = lower($3)",
    [userId, normalized, trimmedAuthor],
  );
  if (existing.length) return;
  await sql(
    `insert into read_books (id, user_id, title, normalized_title, author, source, isbn)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [randomUUID(), userId, trimmedTitle, normalized, trimmedAuthor || "Unknown Author", source, isbn || null],
  );
}

export async function removeReadBook(userId: string, id: string): Promise<void> {
  await sql("delete from read_books where user_id = $1 and id = $2", [userId, id]);
}

export async function markRead(userId: string, key: string): Promise<void> {
  const rows = await sql<{ title: string; author: string; isbn: string | null }>(
    "select title, author, isbn from catalog_books where user_id = $1 and work_key = $2",
    [userId, key],
  );
  if (!rows[0]) throw new Error("Book not found.");
  await addReadBook(userId, rows[0].title, rows[0].author, "Discover", rows[0].isbn || undefined);
  await sql(
    `insert into book_flags (user_id, work_key, wishlist, dismissed)
     values ($1, $2, false, false)
     on conflict (user_id, work_key) do update set wishlist = false`,
    [userId, key],
  );
}

export async function setFlag(
  userId: string,
  key: string,
  patch: { wishlist?: boolean; dismissed?: boolean },
): Promise<void> {
  await sql(
    `insert into book_flags (user_id, work_key, wishlist, dismissed)
     values ($1, $2, false, false)
     on conflict (user_id, work_key) do nothing`,
    [userId, key],
  );
  if (patch.wishlist !== undefined) {
    await sql("update book_flags set wishlist = $3 where user_id = $1 and work_key = $2", [
      userId,
      key,
      patch.wishlist,
    ]);
  }
  if (patch.dismissed !== undefined) {
    await sql("update book_flags set dismissed = $3 where user_id = $1 and work_key = $2", [
      userId,
      key,
      patch.dismissed,
    ]);
  }
}

export async function setLanguage(userId: string, language: string): Promise<void> {
  await ensureShelf(userId);
  await sql("update shelves set language = $1, updated_at = now() where user_id = $2", [language, userId]);
}

export async function loadSample(userId: string): Promise<void> {
  for (const author of SAMPLE_AUTHORS) await addAuthor(userId, author);
  for (const book of SAMPLE_READ_BOOKS) {
    await addReadBook(userId, book.title, book.author, "Sample reader");
  }
}

async function setProgress(userId: string, pct: number, text: string, status = "running") {
  await sql(
    `update shelves set radar_status = $2, radar_progress = $3::jsonb, updated_at = now() where user_id = $1`,
    [userId, status, JSON.stringify({ pct, text })],
  );
}

export async function runRadarCheck(userId: string, trigger: "manual" | "auto" | "initial"): Promise<void> {
  const shelf = await ensureShelf(userId);
  if (shelf.radar_status === "running") return;
  const authors = capAuthors(
    await sql<{ id: string; name: string; active: boolean }>(
      "select id, name, active from authors where user_id = $1 and active = true order by last_checked_at asc nulls first, added_at asc",
      [userId],
    ),
  );
  if (!authors.length) {
    throw new Error("Add at least one author before scanning.");
  }
  await assertScanAllowed(`owner:${userId}`);

  const checkId = randomUUID();
  await sql(
    `insert into radar_checks (id, user_id, trigger, status) values ($1, $2, $3, 'running')`,
    [checkId, userId, trigger],
  );
  await setProgress(userId, 4, "Starting weekly radar scan…");

  const previous = await sql<{ work_key: string }>(
    "select work_key from catalog_books where user_id = $1",
    [userId],
  );
  const previousKeys = new Set(previous.map((row) => row.work_key));
  const hadPriorCheck = Boolean(shelf.last_checked_at);
  const seen = new Set<string>();
  const newKeys: string[] = [];

  try {
    for (let i = 0; i < authors.length; i++) {
      const author = authors[i];
      const pct = Math.round(((i + 0.15) / authors.length) * 100);
      await setProgress(userId, pct, `Scanning ${author.name} (${i + 1}/${authors.length})…`);
      const works = await cachedDiscover(author.name);
      for (const work of works) {
        seen.add(work.workKey);
        const existing = await sql<{ first_seen_at: string }>(
          "select first_seen_at from catalog_books where user_id = $1 and work_key = $2",
          [userId, work.workKey],
        );
        await sql(
          `insert into catalog_books (
             user_id, work_key, title, author, authors, published_date, published_year, language,
             isbn, cover_urls, description, sources, first_seen_at, last_seen_at, discovered_in_check_id
           ) values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10::jsonb,$11,$12::jsonb, now(), now(), $13)
           on conflict (user_id, work_key) do update set
             title = excluded.title,
             author = excluded.author,
             authors = excluded.authors,
             published_date = coalesce(excluded.published_date, catalog_books.published_date),
             published_year = coalesce(excluded.published_year, catalog_books.published_year),
             language = coalesce(excluded.language, catalog_books.language),
             isbn = coalesce(excluded.isbn, catalog_books.isbn),
             cover_urls = excluded.cover_urls,
             description = coalesce(excluded.description, catalog_books.description),
             sources = excluded.sources,
             last_seen_at = now()`,
          [
            userId,
            work.workKey,
            work.title,
            work.author,
            JSON.stringify(work.authors),
            work.publishedDate,
            work.publishedYear,
            work.language,
            work.isbn,
            JSON.stringify(work.coverUrls),
            work.description,
            JSON.stringify(work.sources),
            checkId,
          ],
        );
        if (hadPriorCheck && !previousKeys.has(work.workKey) && !existing.length) {
          newKeys.push(work.workKey);
        }
      }
      await sql("update authors set last_checked_at = now() where user_id = $1 and id = $2", [userId, author.id]);
    }

    const activeNames = authors.map((author) => author.name.toLowerCase());
    const stale = await sql<{ work_key: string; author: string }>(
      "select work_key, author from catalog_books where user_id = $1",
      [userId],
    );
    for (const row of stale) {
      if (activeNames.includes(row.author.toLowerCase()) && !seen.has(row.work_key)) {
        await sql("delete from catalog_books where user_id = $1 and work_key = $2", [userId, row.work_key]);
      }
    }

    for (const key of newKeys) {
      await sql(
        "insert into radar_new_books (check_id, user_id, work_key) values ($1, $2, $3) on conflict do nothing",
        [checkId, userId, key],
      );
    }

    const finished = new Date();
    const next = new Date(finished.getTime() + WEEK_MS);
    const statusText =
      hadPriorCheck && newKeys.length === 0
        ? "All caught up — no new books this week"
        : hadPriorCheck
          ? `${newKeys.length} new since last check`
          : "Catalog scan complete";
    await sql(
      `update radar_checks set finished_at = now(), status = 'complete', new_count = $2, scanned_authors = $3 where id = $1`,
      [checkId, newKeys.length, authors.length],
    );
    await sql(
      `update shelves set
         last_checked_at = $2,
         next_check_at = $3,
         last_check_new_count = $4,
         last_check_status = $5,
         radar_status = 'idle',
         radar_progress = $6::jsonb,
         updated_at = now()
       where user_id = $1`,
      [userId, finished.toISOString(), next.toISOString(), newKeys.length, statusText, JSON.stringify({ pct: 100, text: statusText })],
    );
  } catch (error) {
    await sql(`update radar_checks set finished_at = now(), status = 'error' where id = $1`, [checkId]);
    await setProgress(userId, 0, error instanceof Error ? error.message : "Scan failed", "idle");
    throw error;
  }
}

export async function maybeAutoCheck(userId: string): Promise<boolean> {
  const shelf = await ensureShelf(userId);
  if (shelf.radar_status === "running") return false;
  const authors = await sql<{ n: string }>(
    "select count(*)::text as n from authors where user_id = $1 and active = true",
    [userId],
  );
  if (Number(authors[0]?.n || 0) === 0) return false;
  const due =
    !shelf.last_checked_at ||
    (shelf.next_check_at !== null && new Date(shelf.next_check_at).getTime() <= Date.now());
  if (!due) return false;
  await runRadarCheck(userId, shelf.last_checked_at ? "auto" : "initial");
  return true;
}

export function weeklyIcs(authorNames: string[]): string {
  const now = new Date();
  const nextWeek = new Date(now.getTime() + WEEK_MS);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = (d: Date) =>
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  const sample = authorNames.slice(0, 5).join(", ") || "your favorite authors";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ShelfRadar//Weekly Book Radar//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:shelfradar-weekly-${now.getTime()}@shelfradar.app`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(nextWeek)}`,
    `DTEND:${stamp(new Date(nextWeek.getTime() + 30 * 60 * 1000))}`,
    "RRULE:FREQ=WEEKLY;INTERVAL=1",
    "SUMMARY:ShelfRadar: Check New Books by Favorite Authors",
    `DESCRIPTION:Open ShelfRadar to check upcoming and unread releases for ${sample}.`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    "DESCRIPTION:ShelfRadar Weekly Book Check",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export { workKey };

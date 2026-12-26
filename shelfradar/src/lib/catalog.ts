import "server-only";
import {
  candidateLanguage,
  englishTokenRatio,
  isbnLanguage,
  keepCandidate,
  lacksEnglishContentWords,
  resolveLanguage,
  stronglyEnglishTitle,
  type CatalogCandidate,
} from "./catalog-filter";
import {
  itunesArtwork,
  openLibraryCover,
  openLibraryIsbnCover,
  sanitizeCoverUrl,
  uniqueCovers,
} from "./covers";
import {
  languageCode,
  normalizePerson,
  normalizeTitle,
  parseDate,
  workKey,
} from "./normalize";

export type MergedWork = {
  workKey: string;
  title: string;
  author: string;
  authors: string[];
  publishedDate: string | null;
  publishedYear: number | null;
  language: string;
  isbn: string | null;
  coverUrls: string[];
  description: string | null;
  sources: string[];
};

const UA = "ShelfRadar/2.0 (personal reading radar; +https://libbyapp.com)";

async function fetchJson<T>(url: string, timeoutMs = 12000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "User-Agent": UA, Accept: "application/json" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function googleCover(links: Array<{ rel?: string; href?: string }> | undefined): string | null {
  const thumb = links?.find((link) => (link.rel || "").includes("thumbnail"))?.href;
  return sanitizeCoverUrl(thumb?.replace("zoom=1", "zoom=2"));
}

function isbnFromIdentifiers(values: Array<{ $t?: string } | string> | undefined): string | null {
  for (const value of values || []) {
    const text = typeof value === "string" ? value : value.$t || "";
    const match = text.match(/ISBN:?\s*([0-9Xx-]{10,17})/i) || text.match(/\b(97[89]\d{10}|\d{9}[\dXx])\b/);
    if (match) return match[1].replace(/-/g, "");
  }
  return null;
}

async function fromGoogleBooksApi(author: string): Promise<CatalogCandidate[]> {
  const queries = [
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`inauthor:"${author}"`)}&orderBy=newest&showPreorders=true&maxResults=40&printType=books`,
    `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`inauthor:"${author}"`)}&orderBy=relevance&showPreorders=true&maxResults=40&printType=books`,
  ];
  const out: CatalogCandidate[] = [];
  for (const url of queries) {
    const data = await fetchJson<{
      items?: Array<{
        volumeInfo?: {
          title?: string;
          authors?: string[];
          publishedDate?: string;
          language?: string;
          description?: string;
          imageLinks?: { thumbnail?: string; smallThumbnail?: string };
          industryIdentifiers?: Array<{ identifier?: string }>;
        };
      }>;
    }>(url);
    if (!data?.items) continue;
    for (const item of data.items) {
      const info = item.volumeInfo;
      if (!info?.title) continue;
      const parsed = parseDate(info.publishedDate);
      out.push({
        title: info.title,
        authors: info.authors || [],
        language: info.language,
        publishedDate: parsed.iso,
        publishedYear: parsed.year,
        isbn: info.industryIdentifiers?.[0]?.identifier || null,
        coverUrls: uniqueCovers([
          info.imageLinks?.thumbnail,
          info.imageLinks?.smallThumbnail,
        ]),
        description: info.description || null,
        source: "google-books",
      });
    }
  }
  return out;
}

async function fromGoogleGdata(author: string): Promise<CatalogCandidate[]> {
  const out: CatalogCandidate[] = [];
  for (const start of [1, 21, 41]) {
    const url =
      `https://www.google.com/books/feeds/volumes?q=${encodeURIComponent(`inauthor:"${author}"`)}` +
      `&orderby=newest&max-results=20&start-index=${start}&alt=json`;
    const data = await fetchJson<{
      feed?: {
        entry?: Array<{
          title?: { $t?: string };
          link?: Array<{ rel?: string; href?: string }>;
          "dc$creator"?: Array<{ $t?: string }>;
          "dc$date"?: Array<{ $t?: string }> | { $t?: string };
          "dc$language"?: Array<{ $t?: string }>;
          "dc$identifier"?: Array<{ $t?: string }>;
          "dc$description"?: Array<{ $t?: string }>;
        }>;
      };
    }>(url);
    const entries = data?.feed?.entry || [];
    if (!entries.length) break;
    for (const entry of entries) {
      const title = entry.title?.$t;
      if (!title) continue;
      const dateRaw = Array.isArray(entry["dc$date"])
        ? entry["dc$date"][0]?.$t
        : entry["dc$date"]?.$t;
      const parsed = parseDate(dateRaw);
      out.push({
        title,
        authors: (entry["dc$creator"] || []).map((c) => c.$t || "").filter(Boolean),
        language: entry["dc$language"]?.[0]?.$t,
        publishedDate: parsed.iso,
        publishedYear: parsed.year,
        isbn: isbnFromIdentifiers(entry["dc$identifier"]),
        coverUrls: uniqueCovers([googleCover(entry.link)]),
        description: entry["dc$description"]?.[0]?.$t || null,
        source: "google-books",
      });
    }
  }
  return out;
}

async function fromItunes(author: string): Promise<CatalogCandidate[]> {
  const terms = [author, `${author} 2026`, `${author} 2027`];
  const out: CatalogCandidate[] = [];
  for (const term of terms) {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=ebook&limit=50&country=us`;
    const data = await fetchJson<{
      results?: Array<{
        trackName?: string;
        artistName?: string;
        releaseDate?: string;
        artworkUrl100?: string;
        description?: string;
      }>;
    }>(url);
    for (const item of data?.results || []) {
      if (!item.trackName) continue;
      const parsed = parseDate(item.releaseDate);
      const authors = (item.artistName || "")
        .split(/\s*(?:&| and )\s*/i)
        .map((name) => name.trim())
        .filter(Boolean);
      out.push({
        title: item.trackName,
        authors,
        language: null,
        publishedDate: parsed.iso,
        publishedYear: parsed.year,
        isbn: null,
        coverUrls: uniqueCovers([itunesArtwork(item.artworkUrl100)]),
        description: item.description || null,
        source: "apple-books",
      });
    }
  }
  return out;
}

async function fromOpenLibrary(author: string, confirmedTitles: Set<string>): Promise<CatalogCandidate[]> {
  const out: CatalogCandidate[] = [];
  const search = await fetchJson<{
    docs?: Array<{
      title?: string;
      author_name?: string[];
      author_key?: string[];
      first_publish_year?: number;
      publish_date?: string[];
      language?: string[];
      isbn?: string[];
      cover_i?: number;
    }>;
  }>(
    `https://openlibrary.org/search.json?author=${encodeURIComponent(author)}&sort=new&limit=50`,
  );
  for (const doc of search?.docs || []) {
    if (!doc.title) continue;
    const year = doc.first_publish_year || null;
    const parsed = parseDate(doc.publish_date?.[0] || (year ? String(year) : null));
    const isbn = doc.isbn?.[0] || null;
    out.push({
      title: doc.title,
      authors: doc.author_name || [],
      language: pickOpenLibraryLanguage(doc.language, doc.title),
      publishedDate: parsed.iso,
      publishedYear: parsed.year || year,
      isbn,
      coverUrls: uniqueCovers([openLibraryCover(doc.cover_i), openLibraryIsbnCover(isbn)]),
      description: null,
      source: "open-library",
    });
  }

  const authors = await fetchJson<{ docs?: Array<{ key?: string; name?: string; work_count?: number; top_work?: string }> }>(
    `https://openlibrary.org/search/authors.json?q=${encodeURIComponent(author)}&limit=8`,
  );
  const matches = (authors?.docs || []).filter(
    (doc) => normalizePerson(doc.name || "") === normalizePerson(author),
  );
  let best: { key: string; score: number; works: Array<{ title?: string; first_publish_date?: string; covers?: number[] }> } | null = null;
  for (const match of matches) {
    if (!match.key) continue;
    const works = await fetchJson<{
      entries?: Array<{ title?: string; first_publish_date?: string; covers?: number[] }>;
    }>(`https://openlibrary.org/authors/${match.key}/works.json?limit=50`);
    const entries = works?.entries || [];
    const top = normalizeTitle(match.top_work || "");
    const score =
      entries.reduce((sum, work) => sum + (confirmedTitles.has(normalizeTitle(work.title || "")) ? 1 : 0), 0) +
      (top && confirmedTitles.has(top) ? 3 : 0);
    if (!best || score > best.score || (score === best.score && entries.length > best.works.length)) {
      best = { key: match.key, score, works: entries };
    }
  }
  if (best && (best.score > 0 || confirmedTitles.size === 0)) {
    const authorKey = best.key.replace(/^\/authors\//, "");
    for (let i = out.length - 1; i >= 0; i--) {
      const keys = (search?.docs || []).find((doc) => doc.title === out[i].title)?.author_key || [];
      if (keys.length && !keys.includes(authorKey) && !confirmedTitles.has(normalizeTitle(out[i].title))) {
        out.splice(i, 1);
      }
    }
    for (const work of best.works) {
      if (!work.title) continue;
      const parsed = parseDate(work.first_publish_date);
      out.push({
        title: work.title,
        authors: [author],
        language: null,
        publishedDate: parsed.iso,
        publishedYear: parsed.year,
        isbn: null,
        coverUrls: uniqueCovers([openLibraryCover(work.covers?.[0])]),
        description: null,
        source: "open-library",
      });
    }
  }
  return out;
}

function pickOpenLibraryLanguage(languages: string[] | undefined, title: string): string | null {
  const codes = (languages || []).map((value) => languageCode(value)).filter(Boolean);
  if (!codes.length) return null;
  const inferred = candidateLanguage({ title, authors: [], language: null, source: "open-library" });
  if (inferred !== "en") return inferred;
  if (codes.includes("en") && englishTokenRatio(title) >= 0.34) return "en";
  if (codes.length === 1) return codes[0];
  if (codes.includes("en")) return "en";
  return codes[0];
}

function preferDate(dates: string[]): string | null {
  if (!dates.length) return null;
  const specific = dates.filter((value) => !value.endsWith("-01-01"));
  const pool = specific.length ? specific : dates;
  return [...pool].sort()[0] || null;
}

function preferTitle(current: string, incoming: string): string {
  const currentJunk = /reese|gma book club|read with jenna/i.test(current);
  const incomingJunk = /reese|gma book club|read with jenna/i.test(incoming);
  if (currentJunk && !incomingJunk) return incoming;
  if (!currentJunk && incomingJunk) return current;
  return current.length <= incoming.length ? current : incoming;
}

function mergeWorks(author: string, candidates: CatalogCandidate[]): MergedWork[] {
  const kept = candidates.filter((candidate) => keepCandidate(candidate, author));
  const groups = new Map<string, CatalogCandidate[]>();
  for (const candidate of kept) {
    const key = workKey(author, candidate.title);
    const list = groups.get(key) || [];
    list.push(candidate);
    groups.set(key, list);
  }

  const merged: MergedWork[] = [];
  const nowYear = new Date().getFullYear();
  for (const [key, editions] of groups) {
    const english = editions.filter((edition) => candidateLanguage(edition) === "en");
    const pool = english.length ? english : editions;
    const confirmed = pool.some((edition) => edition.source !== "open-library");
    const years = pool.map((edition) => edition.publishedYear || 0);
    const maxYear = Math.max(0, ...years);
    if (!confirmed && maxYear >= nowYear + 2) continue;
    pool.sort((a, b) => {
      const aCover = (a.coverUrls || []).length;
      const bCover = (b.coverUrls || []).length;
      if (bCover !== aCover) return bCover - aCover;
      return (a.publishedDate || "9999").localeCompare(b.publishedDate || "9999");
    });
    const best = pool[0];
    const dates = pool
      .map((edition) => edition.publishedDate)
      .filter((value): value is string => Boolean(value));
    const publishedDate = preferDate(dates) || best.publishedDate || null;
    const year = publishedDate ? Number(publishedDate.slice(0, 4)) : best.publishedYear || null;
    const title = pool.reduce((current, edition) => preferTitle(current, edition.title), best.title);
    const language = resolveLanguage({
      title,
      language: candidateLanguage(english[0] || best),
      isbn: pool.find((edition) => edition.isbn)?.isbn || best.isbn,
    });
    merged.push({
      workKey: key,
      title,
      author,
      authors: best.authors,
      publishedDate,
      publishedYear: Number.isFinite(year) ? year : null,
      language: languageCode(language) || language,
      isbn: pool.find((edition) => edition.isbn)?.isbn || null,
      coverUrls: uniqueCovers(pool.flatMap((edition) => edition.coverUrls || [])),
      description: pool.find((edition) => edition.description)?.description || null,
      sources: [...new Set(editions.map((edition) => edition.source))],
    });
  }
  return merged;
}

function resolveLanguages(candidates: CatalogCandidate[]): CatalogCandidate[] {
  const known = new Map<string, Set<string>>();
  for (const candidate of candidates) {
    const coded = languageCode(candidate.language);
    if (!coded) continue;
    const key = candidate.title.trim().toLowerCase();
    const set = known.get(key) || new Set<string>();
    set.add(coded);
    known.set(key, set);
  }
  return candidates.map((candidate) => {
    const peers = known.get(candidate.title.trim().toLowerCase()) || new Set<string>();
    const foreignPeer = [...peers].find((code) => code !== "en" && code !== "und");
    const peerLanguage =
      foreignPeer && englishTokenRatio(candidate.title) < 0.5 && !/^(the|a|an)\b/i.test(candidate.title)
        ? foreignPeer
        : candidate.language || (peers.has("en") ? "en" : [...peers][0]);
    const language = resolveLanguage({
      title: candidate.title,
      language: candidate.language && languageCode(candidate.language) !== "en" ? candidate.language : peerLanguage,
      isbn: candidate.isbn,
    });
    return { ...candidate, language };
  });
}

export async function discoverAuthorWorks(author: string): Promise<MergedWork[]> {
  const [googleApi, gdata, itunes] = await Promise.all([
    fromGoogleBooksApi(author),
    fromGoogleGdata(author),
    fromItunes(author),
  ]);
  const confirmed = [...googleApi, ...gdata, ...itunes];
  const confirmedTitles = new Set(confirmed.map((candidate) => normalizeTitle(candidate.title)).filter(Boolean));
  const openLibrary = await fromOpenLibrary(author, confirmedTitles);
  const openLibraryKept = openLibrary;
  const englishTitles = new Set(
    confirmed
      .filter((candidate) => {
        const coded = languageCode(candidate.language);
        return (
          coded === "en" ||
          isbnLanguage(candidate.isbn) === "en" ||
          stronglyEnglishTitle(candidate.title) ||
          !lacksEnglishContentWords(candidate.title)
        );
      })
      .map((candidate) => normalizeTitle(candidate.title)),
  );
  const resolved = resolveLanguages([...confirmed, ...openLibraryKept]).map((candidate) => {
    if (
      lacksEnglishContentWords(candidate.title) &&
      !englishTitles.has(normalizeTitle(candidate.title)) &&
      isbnLanguage(candidate.isbn) !== "en"
    ) {
      return { ...candidate, language: "und" };
    }
    return candidate;
  });
  return mergeWorks(author, resolved);
}

export function isUpcomingOrNew(work: { publishedYear: number | null; publishedDate: string | null }, now = new Date()): boolean {
  const year = work.publishedYear || (work.publishedDate ? Number(work.publishedDate.slice(0, 4)) : null);
  if (year && year >= 2026) return true;
  if (work.publishedDate) {
    const date = new Date(`${work.publishedDate}T00:00:00Z`);
    const horizon = new Date(now);
    horizon.setMonth(horizon.getMonth() - 10);
    return date >= horizon;
  }
  return false;
}

export function isFutureRelease(work: { publishedDate: string | null }, now = new Date()): boolean {
  if (!work.publishedDate) return false;
  return new Date(`${work.publishedDate}T00:00:00Z`) > now;
}

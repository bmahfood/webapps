import { normalizeTitle } from "./normalize";
import { SAMPLE_AUTHORS, SAMPLE_READ_BOOKS } from "./sample";

export type VisitorBook = {
  workKey: string;
  title: string;
  author: string;
  publishedDate: string | null;
  publishedYear: number | null;
  language: string | null;
  coverUrls: string[];
  wishlist: boolean;
  dismissed: boolean;
  isNew: boolean;
  isUpcoming: boolean;
  isFuture: boolean;
  libbyUrl: string;
  preorderUrl: string | null;
};

export type VisitorShelf = {
  viewer: { name: string; email: string };
  language: string;
  languages: Array<{ code: string; label: string }>;
  authors: Array<{
    id: string;
    name: string;
    active: boolean;
    lastCheckedAt: string | null;
    booksReadCount: number;
    unreadCount: number;
  }>;
  books: VisitorBook[];
  readBooks: Array<{ id: string; title: string; author: string; source: string | null; dateAdded: string }>;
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

type StoredShelf = {
  language: string;
  authors: Array<{ id: string; name: string; active: boolean; addedAt: string }>;
  readBooks: Array<{ id: string; title: string; author: string; source: string | null; dateAdded: string }>;
  catalog: Array<Omit<VisitorBook, "wishlist" | "dismissed" | "isNew">>;
  flags: Record<string, { wishlist: boolean; dismissed: boolean }>;
  seenKeys: string[];
  lastCheckedAt: string | null;
  nextCheckAt: string | null;
  lastCheckStatus: string | null;
  newKeys: string[];
};

const KEY = "shelfradar.visitor.shelf.v1";

function emptyStored(): StoredShelf {
  return {
    language: "en",
    authors: [],
    readBooks: [],
    catalog: [],
    flags: {},
    seenKeys: [],
    lastCheckedAt: null,
    nextCheckAt: null,
    lastCheckStatus: null,
    newKeys: [],
  };
}

export function loadStored(): StoredShelf {
  if (typeof window === "undefined") return emptyStored();
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? { ...emptyStored(), ...(JSON.parse(raw) as StoredShelf) } : emptyStored();
  } catch {
    return emptyStored();
  }
}

export function saveStored(shelf: StoredShelf): void {
  window.localStorage.setItem(KEY, JSON.stringify(shelf));
}

function isRead(stored: StoredShelf, title: string, author: string): boolean {
  const norm = normalizeTitle(title);
  return stored.readBooks.some(
    (book) => normalizeTitle(book.title) === norm && book.author.toLowerCase() === author.toLowerCase(),
  );
}

export function toShelf(stored: StoredShelf): VisitorShelf {
  const books = stored.catalog
    .filter((book) => !isRead(stored, book.title, book.author))
    .filter((book) => stored.language === "all" || (book.language || "en") === stored.language)
    .map((book) => ({
      ...book,
      wishlist: Boolean(stored.flags[book.workKey]?.wishlist),
      dismissed: Boolean(stored.flags[book.workKey]?.dismissed),
      isNew: stored.newKeys.includes(book.workKey),
    }));
  const languages = [...new Set(stored.catalog.map((book) => book.language || "en"))].map((code) => ({
    code,
    label: code === "en" ? "English" : code.toUpperCase(),
  }));
  return {
    viewer: { name: "Guest", email: "" },
    language: stored.language,
    languages: languages.length ? languages : [{ code: "en", label: "English" }],
    authors: stored.authors.map((author) => ({
      id: author.id,
      name: author.name,
      active: author.active,
      lastCheckedAt: stored.lastCheckedAt,
      booksReadCount: stored.readBooks.filter((book) => book.author.toLowerCase() === author.name.toLowerCase()).length,
      unreadCount: books.filter((book) => book.author.toLowerCase() === author.name.toLowerCase() && !book.dismissed).length,
    })),
    books,
    readBooks: stored.readBooks,
    radar: {
      lastCheckedAt: stored.lastCheckedAt,
      nextCheckAt: stored.nextCheckAt,
      lastCheckNewCount: stored.newKeys.length,
      lastCheckStatus: stored.lastCheckStatus,
      status: "idle",
      progress: null,
      due:
        stored.authors.some((author) => author.active) &&
        (!stored.nextCheckAt || new Date(stored.nextCheckAt).getTime() <= Date.now()),
      newKeys: stored.newKeys,
    },
  };
}

export function addVisitorAuthor(name: string): VisitorShelf {
  const stored = loadStored();
  const trimmed = name.trim();
  if (trimmed && !stored.authors.some((author) => author.name.toLowerCase() === trimmed.toLowerCase())) {
    stored.authors.push({ id: crypto.randomUUID(), name: trimmed, active: true, addedAt: new Date().toISOString() });
    saveStored(stored);
  }
  return toShelf(stored);
}

export function setVisitorAuthorActive(id: string, active: boolean): VisitorShelf {
  const stored = loadStored();
  stored.authors = stored.authors.map((author) => (author.id === id ? { ...author, active } : author));
  saveStored(stored);
  return toShelf(stored);
}

export function removeVisitorAuthor(id: string): VisitorShelf {
  const stored = loadStored();
  const author = stored.authors.find((item) => item.id === id);
  stored.authors = stored.authors.filter((item) => item.id !== id);
  if (author) stored.catalog = stored.catalog.filter((book) => book.author.toLowerCase() !== author.name.toLowerCase());
  saveStored(stored);
  return toShelf(stored);
}

export function addVisitorRead(title: string, author: string, source = "Manual"): VisitorShelf {
  const stored = loadStored();
  if (!stored.readBooks.some((book) => normalizeTitle(book.title) === normalizeTitle(title) && book.author.toLowerCase() === author.toLowerCase())) {
    stored.readBooks.unshift({
      id: crypto.randomUUID(),
      title,
      author,
      source,
      dateAdded: new Date().toISOString(),
    });
  }
  saveStored(stored);
  return toShelf(stored);
}

export function removeVisitorRead(id: string): VisitorShelf {
  const stored = loadStored();
  stored.readBooks = stored.readBooks.filter((book) => book.id !== id);
  saveStored(stored);
  return toShelf(stored);
}

export function markVisitorRead(workKey: string): VisitorShelf {
  const stored = loadStored();
  const book = stored.catalog.find((item) => item.workKey === workKey);
  if (book) {
    saveStored(stored);
    return addVisitorRead(book.title, book.author, "Discover");
  }
  return toShelf(stored);
}

export function setVisitorFlag(workKey: string, patch: { wishlist?: boolean; dismissed?: boolean }): VisitorShelf {
  const stored = loadStored();
  stored.flags[workKey] = {
    wishlist: patch.wishlist ?? stored.flags[workKey]?.wishlist ?? false,
    dismissed: patch.dismissed ?? stored.flags[workKey]?.dismissed ?? false,
  };
  saveStored(stored);
  return toShelf(stored);
}

export function setVisitorLanguage(language: string): VisitorShelf {
  const stored = loadStored();
  stored.language = language;
  saveStored(stored);
  return toShelf(stored);
}

export function loadVisitorSample(): VisitorShelf {
  const stored = loadStored();
  for (const name of SAMPLE_AUTHORS) {
    if (!stored.authors.some((author) => author.name === name)) {
      stored.authors.push({ id: crypto.randomUUID(), name, active: true, addedAt: new Date().toISOString() });
    }
  }
  for (const book of SAMPLE_READ_BOOKS) {
    if (!stored.readBooks.some((item) => item.title === book.title && item.author === book.author)) {
      stored.readBooks.push({
        id: crypto.randomUUID(),
        title: book.title,
        author: book.author,
        source: "Sample reader",
        dateAdded: new Date().toISOString(),
      });
    }
  }
  saveStored(stored);
  return toShelf(stored);
}

export function applyVisitorScan(
  books: Array<Omit<VisitorBook, "wishlist" | "dismissed" | "isNew">>,
): VisitorShelf {
  const stored = loadStored();
  const previous = new Set(stored.seenKeys);
  const hadCheck = Boolean(stored.lastCheckedAt);
  stored.catalog = books;
  const keys = books.map((book) => book.workKey);
  stored.newKeys = hadCheck ? keys.filter((key) => !previous.has(key)) : [];
  stored.seenKeys = [...new Set([...stored.seenKeys, ...keys])];
  const finished = new Date();
  stored.lastCheckedAt = finished.toISOString();
  stored.nextCheckAt = new Date(finished.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
  stored.lastCheckStatus =
    hadCheck && stored.newKeys.length === 0
      ? "All caught up — no new books this week"
      : hadCheck
        ? `${stored.newKeys.length} new since last check`
        : "Catalog scan complete";
  saveStored(stored);
  return toShelf(stored);
}

export function visitorBackup(): unknown {
  const stored = loadStored();
  return {
    app: "ShelfRadar",
    version: 2,
    exportedAt: new Date().toISOString(),
    language: stored.language,
    authors: stored.authors.map((author) => ({ name: author.name, active: author.active })),
    readBooks: stored.readBooks.map((book) => ({ title: book.title, author: book.author, source: book.source })),
    flags: Object.entries(stored.flags).map(([work_key, flag]) => ({ work_key, ...flag })),
  };
}

export function restoreVisitorBackup(payload: unknown): VisitorShelf {
  const data = payload as {
    language?: string;
    authors?: Array<{ name?: string; active?: boolean }>;
    readBooks?: Array<{ title?: string; author?: string; source?: string }>;
    flags?: Array<{ work_key?: string; wishlist?: boolean; dismissed?: boolean }>;
  };
  const stored = emptyStored();
  stored.language = data.language || "en";
  for (const author of data.authors || []) {
    if (author.name) stored.authors.push({ id: crypto.randomUUID(), name: author.name, active: author.active !== false, addedAt: new Date().toISOString() });
  }
  for (const book of data.readBooks || []) {
    if (book.title) {
      stored.readBooks.push({
        id: crypto.randomUUID(),
        title: book.title,
        author: book.author || "Unknown Author",
        source: book.source || "Backup",
        dateAdded: new Date().toISOString(),
      });
    }
  }
  for (const flag of data.flags || []) {
    if (flag.work_key) stored.flags[flag.work_key] = { wishlist: Boolean(flag.wishlist), dismissed: Boolean(flag.dismissed) };
  }
  saveStored(stored);
  return toShelf(stored);
}

export function visitorCsv(): string {
  const shelf = toShelf(loadStored());
  const rows = [["Title", "Author", "Published", "Wish List"]];
  for (const book of shelf.books.filter((item) => !item.dismissed)) {
    rows.push([book.title, book.author, book.publishedDate || "", book.wishlist ? "Yes" : ""]);
  }
  return rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(",")).join("\n");
}

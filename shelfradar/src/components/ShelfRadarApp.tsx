"use client";

import { Cover } from "@/components/Cover";
import {
  addVisitorAuthor,
  addVisitorRead,
  applyVisitorScan,
  loadStored,
  loadVisitorSample,
  markVisitorRead,
  removeVisitorAuthor,
  removeVisitorRead,
  restoreVisitorBackup,
  setVisitorAuthorActive,
  setVisitorFlag,
  setVisitorLanguage,
  toShelf,
  visitorBackup,
} from "@/lib/visitor-shelf";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

type Tab = "discover" | "authors" | "read" | "import" | "codes";
type Access = "loading" | "locked" | "visitor" | "owner";
type Filter = "all" | "upcoming" | "recent" | "wishlist" | "new" | "hidden";

type Shelf = {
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
  books: Array<{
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
  }>;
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

type Preview = {
  authors: Array<{ name: string; count: number }>;
  books: Array<{ title: string; author: string; isbn?: string }>;
};

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store", credentials: "same-origin" });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok || data.error) throw new Error(data.error || "Request failed");
  return data;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function visitorIcs(authorNames: string[]): string {
  const now = new Date();
  const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = (d: Date) =>
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;
  const sample = authorNames.slice(0, 5).join(", ") || "your favorite authors";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//ShelfRadar//Weekly Book Radar//EN",
    "BEGIN:VEVENT",
    `UID:shelfradar-weekly-${now.getTime()}@shelfradar.app`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(nextWeek)}`,
    `DTEND:${stamp(new Date(nextWeek.getTime() + 30 * 60 * 1000))}`,
    "RRULE:FREQ=WEEKLY;INTERVAL=1",
    "SUMMARY:ShelfRadar: Check New Books by Favorite Authors",
    `DESCRIPTION:Open ShelfRadar to check upcoming and unread releases for ${sample}.`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function mutateVisitor(url: string, init: RequestInit): Shelf {
  const method = (init.method || "GET").toUpperCase();
  const body = typeof init.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : {};
  if (url === "/api/shelf" && method === "PATCH") {
    return setVisitorLanguage(String(body.language || "en")) as Shelf;
  }
  if (url === "/api/authors" && method === "POST") {
    const name = String(body.name || "").trim();
    if (!name) throw new Error("Enter an author name.");
    return addVisitorAuthor(name) as Shelf;
  }
  if (url === "/api/authors" && method === "PATCH") {
    return setVisitorAuthorActive(String(body.id || ""), body.active !== false) as Shelf;
  }
  if (url === "/api/authors" && method === "DELETE") {
    return removeVisitorAuthor(String(body.id || "")) as Shelf;
  }
  if (url === "/api/books" && method === "POST") {
    if (body.action === "read") return markVisitorRead(String(body.workKey || "")) as Shelf;
    if (body.action === "wishlist") {
      return setVisitorFlag(String(body.workKey || ""), { wishlist: Boolean(body.wishlist) }) as Shelf;
    }
    if (body.action === "dismiss") {
      return setVisitorFlag(String(body.workKey || ""), { dismissed: body.dismissed !== false }) as Shelf;
    }
    if (body.action === "log") {
      const title = String(body.title || "").trim();
      if (!title) throw new Error("Enter a book title.");
      return addVisitorRead(title, String(body.author || "Unknown Author")) as Shelf;
    }
    if (body.action === "unread") return removeVisitorRead(String(body.id || "")) as Shelf;
  }
  if (url === "/api/import" && method === "POST" && body.confirm) {
    const authors = Array.isArray(body.authors) ? (body.authors as string[]) : [];
    const books = Array.isArray(body.books) ? (body.books as Array<{ title?: string; author?: string }>) : [];
    if (authors.length > 40 || books.length > 500) throw new Error("That import is too large. Confirm a smaller batch.");
    for (const name of authors) addVisitorAuthor(name);
    for (const book of books) {
      if (book.title) addVisitorRead(book.title, book.author || "Unknown Author", "Import");
    }
    return toShelf(loadStored()) as Shelf;
  }
  if (url === "/api/backup" && method === "POST") {
    return restoreVisitorBackup(body) as Shelf;
  }
  throw new Error("That action is not available on this shelf.");
}

function formatWhen(value: string | null): string {
  if (!value) return "Not scanned yet";
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function releaseLabel(book: Shelf["books"][number]): string {
  if (!book.publishedDate && !book.publishedYear) return "Unread backlist";
  const date = book.publishedDate ? new Date(`${book.publishedDate}T00:00:00`) : null;
  if (book.isFuture && date) {
    const days = Math.ceil((date.getTime() - Date.now()) / 86400000);
    const pretty = date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    return days > 0 ? `Coming ${pretty} · ${days}d` : `Out ${pretty}`;
  }
  if (book.isUpcoming && date) {
    return `New · ${date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}`;
  }
  return book.publishedDate || String(book.publishedYear);
}

export function ShelfRadarApp() {
  const [shelf, setShelf] = useState<Shelf | null>(null);
  const [access, setAccess] = useState<Access>("loading");
  const [unlockCode, setUnlockCode] = useState("");
  const [adminSecret, setAdminSecret] = useState("");
  const [codes, setCodes] = useState<Array<{ id: string; code: string; label: string; maxUses: number | null; useCount: number; disabled: boolean }>>([]);
  const [newCode, setNewCode] = useState("");
  const [newLabel, setNewLabel] = useState("");
  const [newMaxUses, setNewMaxUses] = useState("");
  const [tab, setTab] = useState<Tab>("discover");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [authorFilter, setAuthorFilter] = useState("all");
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState({ pct: 0, text: "" });
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selectedAuthors, setSelectedAuthors] = useState<Record<string, boolean>>({});
  const [authorName, setAuthorName] = useState("");
  const [bookTitle, setBookTitle] = useState("");
  const [bookAuthor, setBookAuthor] = useState("");
  const [importTab, setImportTab] = useState<"libby" | "excel" | "manual">("libby");
  const pollRef = useRef<number | null>(null);
  const accessRef = useRef<Access>("loading");

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 3200);
  };

  const load = useCallback(async () => {
    const session = await api<{ unlocked: boolean; role: "owner" | "visitor" | null }>("/api/session");
    if (!session.unlocked) {
      setAccess("locked");
      setShelf(null);
      throw new Error("locked");
    }
    if (session.role === "visitor") {
      setAccess("visitor");
      accessRef.current = "visitor";
      const data = toShelf(loadStored()) as Shelf;
      setShelf(data);
      return data;
    }
    setAccess("owner");
    accessRef.current = "owner";
    const data = await api<Shelf>("/api/shelf");
    setShelf(data);
    const listed = await api<{ codes: typeof codes }>("/api/admin/codes");
    setCodes(listed.codes);
    return data;
  }, []);

  const stopPoll = useCallback(() => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = null;
  }, []);

  const startPoll = useCallback(() => {
    stopPoll();
    pollRef.current = window.setInterval(async () => {
      try {
        const data = await api<{ radar: Shelf["radar"] }>("/api/radar/status");
        if (data.radar.progress) setProgress(data.radar.progress);
        if (data.radar.status !== "running") {
          stopPoll();
          setScanning(false);
          await load();
        }
      } catch {
        // Keep the current scan UI if a poll fails.
      }
    }, 700);
  }, [load, stopPoll]);

  const runCheck = useCallback(
    async (trigger: "manual" | "auto" | "initial" = "manual") => {
      setScanning(true);
      setProgress({ pct: 6, text: "Scanning catalogs for new releases…" });
      if (accessRef.current !== "visitor") startPoll();
      try {
        if (accessRef.current === "visitor") {
          const authors = loadStored().authors.filter((author) => author.active).map((author) => author.name);
          const scanned = await api<{ books: Shelf["books"] }>("/api/visitor/scan", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ authors }),
          });
          const data = applyVisitorScan(scanned.books) as Shelf;
          setShelf(data);
          notify(data.radar.lastCheckStatus || "Radar updated");
          return;
        }
        const data = await api<Shelf>("/api/radar/check", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ trigger }),
        });
        setShelf(data);
        notify(data.radar.lastCheckStatus || "Radar updated");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Scan failed");
      } finally {
        stopPoll();
        setScanning(false);
      }
    },
    [startPoll, stopPoll],
  );

  useEffect(() => {
    accessRef.current = access;
  }, [access]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const params = new URLSearchParams(window.location.search);
        const magic = params.get("code");
        if (magic) {
          try {
            await api("/api/unlock", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ code: magic }),
            });
            window.history.replaceState({}, "", window.location.pathname);
          } catch (err) {
            if (!cancelled) {
              setAccess("locked");
              setError(err instanceof Error ? err.message : "That unlock code is not valid.");
            }
            return;
          }
        }
        const data = await load();
        if (!cancelled && data.radar.due) await runCheck(data.radar.lastCheckedAt ? "auto" : "initial");
      } catch (err) {
        if (!cancelled && !(err instanceof Error && err.message === "locked")) {
          setError(err instanceof Error ? err.message : "Could not load your shelf");
        }
      }
    })();
    return () => {
      cancelled = true;
      stopPoll();
    };
  }, [load, runCheck, stopPoll]);

  const visibleBooks = useMemo(() => {
    if (!shelf) return [];
    return shelf.books.filter((book) => {
      if (filter !== "hidden" && book.dismissed) return false;
      if (filter === "hidden" && !book.dismissed) return false;
      if (filter === "upcoming" && !book.isUpcoming) return false;
      if (filter === "recent") {
        const year = book.publishedYear || 0;
        if (book.isUpcoming || year < new Date().getFullYear() - 2) return false;
      }
      if (filter === "wishlist" && !book.wishlist) return false;
      if (filter === "new" && !book.isNew) return false;
      if (authorFilter !== "all" && book.author !== authorFilter) return false;
      if (query && !`${book.title} ${book.author}`.toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    }).sort((a, b) => {
      if (filter === "upcoming") {
        return (a.publishedDate || "9999").localeCompare(b.publishedDate || "9999");
      }
      return (b.publishedDate || "").localeCompare(a.publishedDate || "");
    });
  }, [shelf, filter, authorFilter, query]);

  const counts = useMemo(() => {
    const books = (shelf?.books || []).filter((book) => !book.dismissed);
    return {
      all: books.length,
      upcoming: books.filter((book) => book.isUpcoming).length,
      recent: books.filter((book) => {
        const year = book.publishedYear || 0;
        return !book.isUpcoming && year >= new Date().getFullYear() - 2;
      }).length,
      wishlist: books.filter((book) => book.wishlist).length,
      neu: books.filter((book) => book.isNew).length,
      hidden: (shelf?.books || []).filter((book) => book.dismissed).length,
    };
  }, [shelf]);

  async function mutate(url: string, init: RequestInit, success?: string) {
    setBusy(true);
    setError(null);
    try {
      if (accessRef.current === "visitor") {
        const data = mutateVisitor(url, init);
        setShelf(data);
        if (success) notify(success);
        return data;
      }
      const data = await api<Shelf>(url, init);
      setShelf(data);
      if (success) notify(success);
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function onImportFile(file: File, source: string) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const data = await api<{ preview: Preview }>(`/api/import?source=${encodeURIComponent(source)}`, {
        method: "POST",
        body: form,
      });
      setPreview(data.preview);
      setSelectedAuthors(Object.fromEntries(data.preview.authors.map((author) => [author.name, true])));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Import failed");
    } finally {
      setBusy(false);
    }
  }

  const empty = Boolean(shelf && shelf.authors.length === 0 && shelf.books.length === 0);

  async function submitUnlock(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/unlock", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(adminSecret.trim() ? { adminSecret } : { code: unlockCode }),
      });
      setUnlockCode("");
      setAdminSecret("");
      const data = await load();
      if (data.radar.due) await runCheck(data.radar.lastCheckedAt ? "auto" : "initial");
    } catch (err) {
      setAccess("locked");
      setError(err instanceof Error ? err.message : "Could not unlock ShelfRadar");
    } finally {
      setBusy(false);
    }
  }

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify(`${label} copied`);
    } catch {
      setError("Could not copy that value.");
    }
  }

  if (access === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="card max-w-md rounded-[28px] px-6 py-10 text-center text-sm text-[#6d6256]">Opening ShelfRadar…</div>
      </div>
    );
  }

  if (access === "locked") {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10">
        <form onSubmit={submitUnlock} className="card w-full max-w-md rounded-[28px] p-6 sm:p-8">
          <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#8c3d2f] text-[#fffaf3]">
            <RadarIcon />
          </div>
          <h1 className="serif text-3xl">Unlock ShelfRadar</h1>
          <p className="mt-2 text-sm leading-6 text-[#5c5146]">
            Enter the unlock code you were given, or open the one-tap link. Your shelf stays on this device.
          </p>
          {error && (
            <div className="mt-4 rounded-2xl border border-[#e2b8ae] bg-[#f8e8e3] px-4 py-3 text-sm text-[#8c3d2f]">{error}</div>
          )}
          <label className="mt-5 block text-sm font-semibold">
            Unlock code
            <input
              value={unlockCode}
              onChange={(event) => setUnlockCode(event.target.value)}
              autoComplete="off"
              className="mt-2 w-full rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 font-medium tracking-wide"
              placeholder="XXXX-XXXX"
            />
          </label>
          <label className="mt-4 block text-sm font-semibold">
            Owner admin secret
            <input
              value={adminSecret}
              onChange={(event) => setAdminSecret(event.target.value)}
              type="password"
              autoComplete="off"
              className="mt-2 w-full rounded-xl border border-[#e4d8c6] bg-white px-3 py-2"
              placeholder="Optional, for the owner"
            />
          </label>
          <button
            disabled={busy || (!unlockCode.trim() && !adminSecret.trim())}
            className="mt-5 w-full rounded-xl bg-[#8c3d2f] px-4 py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            {busy ? "Unlocking…" : "Unlock ShelfRadar"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24 md:pb-10">
      {toast && (
        <div className="fixed right-4 top-4 z-50 rounded-2xl bg-[#241c14] px-4 py-3 text-sm text-[#fffaf3] shadow-lg">
          {toast}
        </div>
      )}

      <header className="sticky top-0 z-30 border-b border-[#e4d8c6] bg-[#f7f2e9]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <button className="flex items-center gap-3 text-left" onClick={() => setTab("discover")}>
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#8c3d2f] text-[#fffaf3] shadow-sm">
              <RadarIcon />
            </span>
            <span>
              <span className="serif block text-[1.35rem] leading-none tracking-tight">ShelfRadar</span>
              <span className="mt-1 hidden text-xs text-[#6d6256] sm:block">Upcoming and unread books by authors you love</span>
            </span>
          </button>

          <nav className="hidden items-center gap-1 rounded-2xl border border-[#e4d8c6] bg-[#efe6d8] p-1 md:flex">
            {(
              [
                ["discover", "Discover", counts.all],
                ["authors", "My Authors", shelf?.authors.length || 0],
                ["read", "Already Read", shelf?.readBooks.length || 0],
                ["import", "Import & Add", null],
                ...(access === "owner" ? ([["codes", "Unlock Codes", codes.length]] as const) : []),
              ] as Array<readonly [Tab, string, number | null]>
            ).map(([id, label, count]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`rounded-xl px-3 py-2 text-sm font-semibold ${
                  tab === id ? "bg-[#fffaf3] text-[#8c3d2f] shadow-sm" : "text-[#5c5146]"
                }`}
              >
                {label}
                {count !== null && <span className="ml-2 rounded-full bg-[#f3eee4] px-1.5 text-xs">{count}</span>}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full border border-[#e4d8c6] bg-[#fffaf3] px-3 py-1.5 text-xs font-medium text-[#5c5146] sm:flex">
              <span className="h-2 w-2 rounded-full bg-[#2f4a3c]" />
              {access === "owner" ? "Synced" : "On this device"}
            </span>
            {access === "owner" && (
              <button
                className="rounded-xl border border-[#e4d8c6] bg-[#fffaf3] px-3 py-2 text-sm font-semibold md:hidden"
                onClick={() => setTab("codes")}
              >
                Codes
              </button>
            )}
            <button
              className="rounded-xl border border-[#e4d8c6] bg-[#fffaf3] px-3 py-2 text-sm font-semibold"
              onClick={() => setTab("import")}
            >
              Move shelf
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 pt-5 sm:px-6">
        {error && (
          <div className="mb-4 rounded-2xl border border-[#e2b8ae] bg-[#f8e8e3] px-4 py-3 text-sm text-[#8c3d2f]">{error}</div>
        )}

        <section className="card mb-5 rounded-3xl p-4 sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#f3e6d4] text-[#8c3d2f]">
                <CalendarIcon />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="serif text-xl">Weekly New-Release Radar</h2>
                  <span className="rounded-full border border-[#c9d7cc] bg-[#e7f0ea] px-2.5 py-0.5 text-xs font-semibold text-[#2f4a3c]">
                    {shelf?.authors.length ? "Active" : "Waiting"}
                  </span>
                  {counts.neu > 0 && (
                    <button
                      onClick={() => {
                        setTab("discover");
                        setFilter("new");
                      }}
                      className="rounded-full bg-[#8c3d2f] px-2.5 py-0.5 text-xs font-semibold text-white"
                    >
                      New since last check · {counts.neu}
                    </button>
                  )}
                </div>
                <p className="mt-1 text-sm leading-6 text-[#6d6256]">
                  <span className="block sm:inline">
                    Last checked: <strong className="text-[#241c14]">{formatWhen(shelf?.radar.lastCheckedAt || null)}</strong>
                  </span>
                  <span className="mx-2 hidden text-[#cbbba6] sm:inline">·</span>
                  <span className="block sm:inline">
                    Next auto-check:{" "}
                    <strong className="text-[#241c14]">
                      {shelf?.authors.length
                        ? shelf.radar.nextCheckAt
                          ? formatWhen(shelf.radar.nextCheckAt)
                          : "Ready now"
                        : "Add authors to start"}
                    </strong>
                  </span>
                </p>
                {shelf?.radar.lastCheckStatus && (
                  <p className="mt-1 text-sm text-[#2f4a3c]">{shelf.radar.lastCheckStatus}</p>
                )}
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              {access === "owner" ? (
                <a
                  href="/api/radar/ics"
                  className="inline-flex items-center justify-center rounded-xl border border-[#e4d8c6] bg-[#f7f2e9] px-3 py-2 text-sm font-semibold"
                >
                  Weekly reminder (.ics)
                </a>
              ) : (
                <button
                  className="inline-flex items-center justify-center rounded-xl border border-[#e4d8c6] bg-[#f7f2e9] px-3 py-2 text-sm font-semibold"
                  onClick={() =>
                    downloadBlob(
                      new Blob([visitorIcs((shelf?.authors || []).map((author) => author.name))], { type: "text/calendar" }),
                      "ShelfRadar-Weekly-Check.ics",
                    )
                  }
                >
                  Weekly reminder (.ics)
                </button>
              )}
              <select
                value={shelf?.language || "en"}
                onChange={(event) =>
                  mutate("/api/shelf", {
                    method: "PATCH",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({ language: event.target.value }),
                  })
                }
                className="rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-sm"
              >
                <option value="en">English</option>
                <option value="all">All languages</option>
                {(shelf?.languages || [])
                  .filter((item) => item.code !== "en")
                  .map((item) => (
                    <option key={item.code} value={item.code}>
                      {item.label}
                    </option>
                  ))}
              </select>
              <button
                disabled={scanning || busy}
                onClick={() => runCheck("manual")}
                className="rounded-xl bg-[#8c3d2f] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
              >
                {scanning ? "Scanning…" : "Check now"}
              </button>
            </div>
          </div>
          {scanning && (
            <div className="mt-4 border-t border-[#eee4d6] pt-3">
              <div className="mb-1 flex justify-between text-xs font-semibold text-[#6d6256]">
                <span>{progress.text || "Scanning…"}</span>
                <span>{progress.pct}%</span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-[#efe6d8]">
                <div className="h-full bg-[#8c3d2f] transition-all" style={{ width: `${Math.max(8, progress.pct)}%` }} />
              </div>
            </div>
          )}
        </section>

        {tab === "discover" && (
          <section className="space-y-4">
            {!shelf ? (
              <div className="card mx-auto max-w-2xl rounded-[28px] px-6 py-10 text-center text-sm text-[#6d6256]">
                Loading your shelf…
              </div>
            ) : empty ? (
              <div className="card mx-auto max-w-2xl rounded-[28px] px-6 py-10 text-center">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#f3e6d4] text-[#8c3d2f]">
                  <BookIcon />
                </div>
                <h3 className="serif text-3xl">Your reading radar is ready</h3>
                <p className="mx-auto mt-3 max-w-lg text-[#5c5146]">
                  Import a Libby timeline, upload an Excel list, or add favorite authors. ShelfRadar finds upcoming and unread books by those authors.
                </p>
                <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                  <button
                    className="rounded-xl bg-[#8c3d2f] px-5 py-3 text-sm font-semibold text-white"
                    onClick={() => setTab("import")}
                  >
                    Import Libby / add authors
                  </button>
                  <button
                    className="rounded-xl border border-[#e4d8c6] bg-white px-5 py-3 text-sm font-semibold"
                    disabled={busy || scanning}
                    onClick={async () => {
                      setBusy(true);
                      setScanning(true);
                      setProgress({ pct: 8, text: "Loading a sample reader and scanning catalogs…" });
                      if (accessRef.current !== "visitor") startPoll();
                      try {
                        if (accessRef.current === "visitor") {
                          setShelf(loadVisitorSample() as Shelf);
                          notify("Sample reader loaded");
                          await runCheck("initial");
                          return;
                        }
                        const data = await api<Shelf>("/api/sample", { method: "POST" });
                        setShelf(data);
                        notify("Sample reader loaded");
                      } catch (err) {
                        setError(err instanceof Error ? err.message : "Could not load sample");
                      } finally {
                        stopPoll();
                        setBusy(false);
                        setScanning(false);
                      }
                    }}
                  >
                    Load sample reader
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="card rounded-3xl p-3 sm:p-4">
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        ["all", "All unread", counts.all],
                        ["upcoming", "Coming soon / new", counts.upcoming],
                        ["recent", "Recent releases", counts.recent],
                        ["wishlist", "Wish list", counts.wishlist],
                        ["new", "New since last check", counts.neu],
                        ["hidden", "Hidden", counts.hidden],
                      ] as const
                    ).map(([id, label, count]) => (
                      <button
                        key={id}
                        onClick={() => setFilter(id)}
                        className={`rounded-xl px-3 py-2 text-sm font-semibold ${
                          filter === id ? "bg-[#241c14] text-[#fffaf3]" : "border border-[#e4d8c6] bg-white text-[#5c5146]"
                        }`}
                      >
                        {label} <span className="ml-1 opacity-70">{count}</span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-col gap-2 border-t border-[#eee4d6] pt-3 sm:flex-row">
                    <input
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      placeholder="Filter by title or author…"
                      className="flex-1 rounded-xl border border-[#e4d8c6] bg-[#f7f2e9] px-3 py-2 text-sm"
                    />
                    <select
                      value={authorFilter}
                      onChange={(event) => setAuthorFilter(event.target.value)}
                      className="rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-sm"
                    >
                      <option value="all">All tracked authors</option>
                      {(shelf?.authors || []).map((author) => (
                        <option key={author.id} value={author.name}>
                          {author.name}
                        </option>
                      ))}
                    </select>
                    {access === "owner" ? (
                      <a
                        href="/api/export/xlsx"
                        className="inline-flex items-center justify-center rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-sm font-semibold"
                      >
                        Export (.xlsx)
                      </a>
                    ) : (
                      <button
                        className="inline-flex items-center justify-center rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-sm font-semibold"
                        onClick={async () => {
                          try {
                            const response = await fetch("/api/visitor/export", {
                              method: "POST",
                              credentials: "same-origin",
                              headers: { "content-type": "application/json" },
                              body: JSON.stringify({
                                books: shelf?.books || [],
                                authors: shelf?.authors || [],
                                readBooks: shelf?.readBooks || [],
                              }),
                            });
                            if (!response.ok) throw new Error("Could not export that shelf.");
                            downloadBlob(await response.blob(), `ShelfRadar-${new Date().toISOString().slice(0, 10)}.xlsx`);
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Could not export that shelf.");
                          }
                        }}
                      >
                        Export (.xlsx)
                      </button>
                    )}
                  </div>
                </div>

                {filter === "new" && counts.neu === 0 && shelf?.radar.lastCheckedAt && (
                  <div className="card rounded-3xl p-8 text-center">
                    <h3 className="serif text-2xl">All caught up — no new books this week</h3>
                    <p className="mt-2 text-sm text-[#6d6256]">The last radar check did not find any titles you had not already seen.</p>
                  </div>
                )}

                {visibleBooks.length === 0 && !(filter === "new" && counts.neu === 0) ? (
                  <div className="card rounded-3xl p-8 text-center text-sm text-[#6d6256]">
                    No books match this filter. Try Check now or switch filters.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {visibleBooks.map((book) => (
                      <article key={book.workKey} className="card flex flex-col justify-between rounded-3xl p-4">
                        <div className="flex gap-3">
                          <Cover title={book.title} author={book.author} urls={book.coverUrls} />
                          <div className="min-w-0">
                            <div className="mb-1 flex flex-wrap gap-1">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                  book.isFuture
                                    ? "bg-[#f3e6d4] text-[#9a6b12]"
                                    : book.isUpcoming
                                      ? "bg-[#e7f0ea] text-[#2f4a3c]"
                                      : "bg-[#efe6d8] text-[#6d6256]"
                                }`}
                              >
                                {releaseLabel(book)}
                              </span>
                              {book.isNew && (
                                <span className="rounded-full bg-[#8c3d2f] px-2 py-0.5 text-[11px] font-semibold text-white">
                                  New
                                </span>
                              )}
                            </div>
                            <h3 className="serif text-lg leading-snug">{book.title}</h3>
                            <p className="text-sm font-semibold text-[#8c3d2f]">{book.author}</p>
                          </div>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#eee4d6] pt-3">
                          <button
                            className="flex-1 rounded-xl bg-[#efe6d8] px-2 py-2 text-xs font-semibold"
                            onClick={() =>
                              mutate("/api/books", {
                                method: "POST",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({ action: "read", workKey: book.workKey }),
                              }, `Marked “${book.title}” read`)
                            }
                          >
                            Mark read
                          </button>
                          <button
                            className={`rounded-xl border px-3 py-2 text-xs font-semibold ${
                              book.wishlist ? "border-[#d7b56a] bg-[#f8efd8] text-[#9a6b12]" : "border-[#e4d8c6] bg-white"
                            }`}
                            onClick={() =>
                              mutate("/api/books", {
                                method: "POST",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({
                                  action: "wishlist",
                                  workKey: book.workKey,
                                  wishlist: !book.wishlist,
                                }),
                              })
                            }
                          >
                            {book.wishlist ? "Saved" : "Wish list"}
                          </button>
                          <button
                            className="rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-xs font-semibold"
                            onClick={() =>
                              mutate("/api/books", {
                                method: "POST",
                                headers: { "content-type": "application/json" },
                                body: JSON.stringify({
                                  action: "dismiss",
                                  workKey: book.workKey,
                                  dismissed: !book.dismissed,
                                }),
                              }, book.dismissed ? "Restored to Discover" : "Hidden from Discover")
                            }
                          >
                            {book.dismissed ? "Restore" : "Hide"}
                          </button>
                          <a
                            href={book.libbyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="rounded-xl bg-[#f3e6d4] px-3 py-2 text-xs font-semibold text-[#8c3d2f]"
                          >
                            Libby
                          </a>
                          {book.preorderUrl && (
                            <a
                              href={book.preorderUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-xs font-semibold"
                            >
                              Pre-order
                            </a>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {tab === "authors" && (
          <section className="space-y-4">
            <div className="flex items-end justify-between gap-3">
              <div>
                <h2 className="serif text-3xl">My Authors</h2>
                <p className="text-sm text-[#6d6256]">ShelfRadar checks these authors for upcoming and unread books.</p>
              </div>
              <button className="rounded-xl bg-[#8c3d2f] px-4 py-2 text-sm font-semibold text-white" onClick={() => setTab("import")}>
                Add author
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {(shelf?.authors || []).map((author) => (
                <article key={author.id} className="card rounded-3xl p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="serif text-2xl">{author.name}</h3>
                      <p className="text-sm text-[#6d6256]">
                        {author.booksReadCount} read · {author.unreadCount} unread found
                      </p>
                    </div>
                    <button
                      className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                        author.active ? "bg-[#e7f0ea] text-[#2f4a3c]" : "bg-[#efe6d8] text-[#6d6256]"
                      }`}
                      onClick={() =>
                        mutate("/api/authors", {
                          method: "PATCH",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ id: author.id, active: !author.active }),
                        })
                      }
                    >
                      {author.active ? "Weekly on" : "Paused"}
                    </button>
                  </div>
                  <div className="mt-3 flex justify-end gap-2">
                    <button
                      className="rounded-lg px-3 py-2 text-sm font-semibold text-[#8c3d2f]"
                      onClick={() => {
                        setAuthorFilter(author.name);
                        setTab("discover");
                      }}
                    >
                      View books
                    </button>
                    <button
                      className="rounded-lg px-3 py-2 text-sm font-semibold text-[#8c3d2f]"
                      onClick={() =>
                        mutate("/api/authors", {
                          method: "DELETE",
                          headers: { "content-type": "application/json" },
                          body: JSON.stringify({ id: author.id }),
                        }, `Removed ${author.name}`)
                      }
                    >
                      Remove
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {tab === "read" && (
          <section className="space-y-4">
            <h2 className="serif text-3xl">Already Read</h2>
            <div className="card overflow-hidden rounded-3xl">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#f7f2e9] text-xs uppercase tracking-wide text-[#6d6256]">
                  <tr>
                    <th className="px-4 py-3">Title</th>
                    <th className="px-4 py-3">Author</th>
                    <th className="hidden px-4 py-3 sm:table-cell">Source</th>
                    <th className="px-4 py-3" />
                  </tr>
                </thead>
                <tbody>
                  {(shelf?.readBooks || []).map((book) => (
                    <tr key={book.id} className="border-t border-[#eee4d6]">
                      <td className="px-4 py-3 font-semibold">{book.title}</td>
                      <td className="px-4 py-3 text-[#5c5146]">{book.author}</td>
                      <td className="hidden px-4 py-3 sm:table-cell">{book.source}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          className="text-sm font-semibold text-[#8c3d2f]"
                          onClick={() =>
                            mutate("/api/books", {
                              method: "POST",
                              headers: { "content-type": "application/json" },
                              body: JSON.stringify({ action: "unread", id: book.id }),
                            })
                          }
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shelf?.readBooks.length && (
                <p className="p-8 text-center text-sm text-[#6d6256]">No books logged yet.</p>
              )}
            </div>
          </section>
        )}

        {tab === "import" && (
          <section className="space-y-4">
            <h2 className="serif text-3xl">Import & Add</h2>
            <div className="card rounded-3xl p-2">
              <div className="grid grid-cols-3 gap-1">
                {(["libby", "excel", "manual"] as const).map((id) => (
                  <button
                    key={id}
                    onClick={() => setImportTab(id)}
                    className={`rounded-2xl px-2 py-2 text-sm font-semibold ${
                      importTab === id ? "bg-[#241c14] text-white" : "text-[#5c5146]"
                    }`}
                  >
                    {id === "libby" ? "Libby" : id === "excel" ? "Excel / CSV" : "Manual"}
                  </button>
                ))}
              </div>
            </div>

            {importTab !== "manual" && (
              <label className="card block cursor-pointer rounded-3xl border-dashed p-8 text-center">
                <input
                  type="file"
                  accept={importTab === "libby" ? ".json,.csv,.html,.htm,.xlsx,.xls" : ".csv,.xlsx,.xls"}
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onImportFile(file, importTab === "libby" ? "Libby Import" : "Excel Upload");
                    event.target.value = "";
                  }}
                />
                <p className="serif text-2xl">
                  {importTab === "libby" ? "Drop a Libby timeline export" : "Drop an Excel or CSV list"}
                </p>
                <p className="mt-2 text-sm text-[#6d6256]">
                  {importTab === "libby"
                    ? "Supports Libby JSON, CSV spreadsheet, and HTML table exports."
                    : "Include Author, plus optional Book Title and Status columns."}
                </p>
              </label>
            )}

            {importTab === "excel" && (
              <a href="/api/template" className="inline-flex text-sm font-semibold text-[#8c3d2f]">
                Download sample template (.xlsx)
              </a>
            )}

            {importTab === "manual" && (
              <div className="grid gap-3 md:grid-cols-2">
                <form
                  className="card rounded-3xl p-5"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    const data = await mutate("/api/authors", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ name: authorName }),
                    }, `Tracking ${authorName}`);
                    setAuthorName("");
                    if (data) await runCheck("manual");
                  }}
                >
                  <h3 className="serif text-2xl">Add author</h3>
                  <input
                    value={authorName}
                    onChange={(event) => setAuthorName(event.target.value)}
                    placeholder="Author name"
                    className="mt-3 w-full rounded-xl border border-[#e4d8c6] px-3 py-2"
                  />
                  <button className="mt-3 rounded-xl bg-[#8c3d2f] px-4 py-2 text-sm font-semibold text-white">Add author</button>
                </form>
                <form
                  className="card rounded-3xl p-5"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    await mutate("/api/books", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ action: "log", title: bookTitle, author: bookAuthor }),
                    }, "Logged as read");
                    setBookTitle("");
                    setBookAuthor("");
                  }}
                >
                  <h3 className="serif text-2xl">Add book you’ve read</h3>
                  <input
                    value={bookTitle}
                    onChange={(event) => setBookTitle(event.target.value)}
                    placeholder="Book title"
                    className="mt-3 w-full rounded-xl border border-[#e4d8c6] px-3 py-2"
                  />
                  <input
                    value={bookAuthor}
                    onChange={(event) => setBookAuthor(event.target.value)}
                    placeholder="Author"
                    className="mt-2 w-full rounded-xl border border-[#e4d8c6] px-3 py-2"
                  />
                  <button className="mt-3 rounded-xl bg-[#2f4a3c] px-4 py-2 text-sm font-semibold text-white">Mark read</button>
                </form>
              </div>
            )}

            {preview && (
              <div className="card rounded-3xl p-5">
                <h3 className="serif text-2xl">Review import</h3>
                <p className="text-sm text-[#6d6256]">
                  {preview.books.length} books · {preview.authors.length} authors
                </p>
                <div className="mt-3 grid gap-2">
                  {preview.authors.map((author) => (
                    <label key={author.name} className="flex items-center justify-between rounded-xl border border-[#e4d8c6] px-3 py-2">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedAuthors[author.name] !== false}
                          onChange={(event) =>
                            setSelectedAuthors((current) => ({ ...current, [author.name]: event.target.checked }))
                          }
                        />
                        {author.name}
                      </span>
                      <span className="text-xs text-[#6d6256]">{author.count}</span>
                    </label>
                  ))}
                </div>
                <div className="mt-4 flex gap-2">
                  <button
                    className="rounded-xl bg-[#8c3d2f] px-4 py-2 text-sm font-semibold text-white"
                    onClick={async () => {
                      const authors = preview.authors.filter((author) => selectedAuthors[author.name] !== false).map((author) => author.name);
                      const data = await mutate("/api/import", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify({
                          confirm: true,
                          authors,
                          books: preview.books,
                          source: importTab === "libby" ? "Libby Import" : "Excel Upload",
                        }),
                      }, "Import saved");
                      setPreview(null);
                      if (data) await runCheck("manual");
                    }}
                  >
                    Confirm import
                  </button>
                  <button className="rounded-xl border border-[#e4d8c6] px-4 py-2 text-sm font-semibold" onClick={() => setPreview(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}

            <div className="card rounded-3xl p-5">
              <h3 className="serif text-2xl">Move shelf</h3>
              <p className="mt-1 text-sm text-[#6d6256]">Download a JSON backup or restore one from another device.</p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                {access === "owner" ? (
                  <a href="/api/backup" className="rounded-xl border border-[#e4d8c6] bg-white px-4 py-2 text-center text-sm font-semibold">
                    Download JSON backup
                  </a>
                ) : (
                  <button
                    className="rounded-xl border border-[#e4d8c6] bg-white px-4 py-2 text-center text-sm font-semibold"
                    onClick={() =>
                      downloadBlob(
                        new Blob([JSON.stringify(visitorBackup(), null, 2)], { type: "application/json" }),
                        `ShelfRadar-backup-${new Date().toISOString().slice(0, 10)}.json`,
                      )
                    }
                  >
                    Download JSON backup
                  </button>
                )}
                <label className="rounded-xl border border-[#e4d8c6] bg-white px-4 py-2 text-center text-sm font-semibold">
                  Restore JSON backup
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      const payload = JSON.parse(await file.text());
                      await mutate("/api/backup", {
                        method: "POST",
                        headers: { "content-type": "application/json" },
                        body: JSON.stringify(payload),
                      }, "Shelf restored");
                    }}
                  />
                </label>
              </div>
            </div>
          </section>
        )}

        {tab === "codes" && access === "owner" && (
          <section className="space-y-4">
            <div>
              <h2 className="serif text-3xl">Admin: Unlock Codes</h2>
              <p className="text-sm text-[#6d6256]">Create codes for friends or buyers, copy a magic link, and revoke access anytime.</p>
            </div>
            <form
              className="card grid gap-3 rounded-3xl p-5 md:grid-cols-4"
              onSubmit={async (event) => {
                event.preventDefault();
                setBusy(true);
                setError(null);
                try {
                  const data = await api<{ codes: typeof codes }>("/api/admin/codes", {
                    method: "POST",
                    headers: { "content-type": "application/json" },
                    body: JSON.stringify({
                      code: newCode || undefined,
                      label: newLabel,
                      maxUses: newMaxUses ? Number(newMaxUses) : null,
                    }),
                  });
                  setCodes(data.codes);
                  setNewCode("");
                  setNewLabel("");
                  setNewMaxUses("");
                  notify("Unlock code created");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not create that code");
                } finally {
                  setBusy(false);
                }
              }}
            >
              <input
                value={newCode}
                onChange={(event) => setNewCode(event.target.value)}
                placeholder="Custom code or leave blank"
                className="rounded-xl border border-[#e4d8c6] px-3 py-2 text-sm"
              />
              <input
                value={newLabel}
                onChange={(event) => setNewLabel(event.target.value)}
                placeholder="Label, e.g. X Friends"
                className="rounded-xl border border-[#e4d8c6] px-3 py-2 text-sm"
              />
              <input
                value={newMaxUses}
                onChange={(event) => setNewMaxUses(event.target.value)}
                placeholder="Max uses, blank = unlimited"
                inputMode="numeric"
                className="rounded-xl border border-[#e4d8c6] px-3 py-2 text-sm"
              />
              <button disabled={busy} className="rounded-xl bg-[#8c3d2f] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60">
                Create code
              </button>
            </form>
            <div className="grid gap-3">
              {codes.map((item) => {
                const magic = `${window.location.origin}/?code=${encodeURIComponent(item.code)}`;
                return (
                  <article key={item.id} className="card rounded-3xl p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="serif text-2xl tracking-wide">{item.code}</h3>
                        <p className="text-sm text-[#6d6256]">
                          {item.label || "No label"} · {item.useCount} redeemed
                          {item.maxUses ? ` / ${item.maxUses}` : " · unlimited"}
                          {item.disabled ? " · disabled" : ""}
                        </p>
                      </div>
                      <button
                        className={`rounded-xl px-3 py-2 text-xs font-semibold ${
                          item.disabled ? "bg-[#e7f0ea] text-[#2f4a3c]" : "bg-[#f8e8e3] text-[#8c3d2f]"
                        }`}
                        onClick={async () => {
                          try {
                            const data = await api<{ codes: typeof codes }>("/api/admin/codes", {
                              method: "PATCH",
                              headers: { "content-type": "application/json" },
                              body: JSON.stringify({ id: item.id, disabled: !item.disabled }),
                            });
                            setCodes(data.codes);
                            notify(item.disabled ? "Code enabled" : "Code revoked");
                          } catch (err) {
                            setError(err instanceof Error ? err.message : "Could not update that code");
                          }
                        }}
                      >
                        {item.disabled ? "Enable" : "Revoke"}
                      </button>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        className="rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-xs font-semibold"
                        onClick={() => copyText(item.code, "Code")}
                      >
                        Copy code
                      </button>
                      <button
                        className="rounded-xl border border-[#e4d8c6] bg-white px-3 py-2 text-xs font-semibold"
                        onClick={() => copyText(magic, "Magic link")}
                      >
                        Copy magic link
                      </button>
                    </div>
                  </article>
                );
              })}
              {!codes.length && <p className="card rounded-3xl p-8 text-center text-sm text-[#6d6256]">No unlock codes yet.</p>}
            </div>
          </section>
        )}
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-[#e4d8c6] bg-[#fffaf3]/95 px-2 py-2 backdrop-blur md:hidden">
        <div className={`grid gap-1 ${access === "owner" ? "grid-cols-5" : "grid-cols-4"}`}>
          {(
            [
              ["discover", "Discover"],
              ["authors", "Authors"],
              ["read", "Read"],
              ["import", "Import"],
              ...(access === "owner" ? ([["codes", "Codes"]] as const) : []),
            ] as Array<readonly [Tab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={`rounded-xl py-2 text-xs font-semibold ${tab === id ? "bg-[#f3e6d4] text-[#8c3d2f]" : "text-[#6d6256]"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

function RadarIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="8" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
      <path d="M12 4v3M12 17v3M4 12h3M17 12h3" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}
function CalendarIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect x="4" y="5" width="16" height="15" rx="2" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 3v4M16 3v4M4 10h16" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}
function BookIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H20v16H7.5A2.5 2.5 0 0 0 5 21.5V5.5Z" stroke="currentColor" strokeWidth="1.8" />
      <path d="M5 18.5A2.5 2.5 0 0 1 7.5 16H20" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}

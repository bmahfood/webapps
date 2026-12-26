const ALLOWED_HOSTS = [
  "books.google.com",
  "books.googleusercontent.com",
  "www.google.com",
  "covers.openlibrary.org",
  "is1-ssl.mzstatic.com",
  "is2-ssl.mzstatic.com",
  "is3-ssl.mzstatic.com",
  "is4-ssl.mzstatic.com",
  "is5-ssl.mzstatic.com",
  "itunes.apple.com",
  "img1.od-cdn.com",
  "img2.od-cdn.com",
  "img3.od-cdn.com",
];

export function sanitizeCoverUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.replace(/^http:\/\//i, "https://"));
    if (url.protocol !== "https:") return null;
    const host = url.hostname.toLowerCase();
    const allowed =
      ALLOWED_HOSTS.includes(host) ||
      host.endsWith(".mzstatic.com") ||
      host.endsWith(".google.com") ||
      host.endsWith(".googleusercontent.com") ||
      host.endsWith(".od-cdn.com");
    if (!allowed) return null;
    if (host.includes("openlibrary.org")) {
      url.searchParams.set("default", "false");
    }
    if (host.includes("google")) {
      url.searchParams.delete("edge");
      if (url.searchParams.get("zoom") === "1") url.searchParams.set("zoom", "2");
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function itunesArtwork(url: string | undefined): string | null {
  if (!url) return null;
  return sanitizeCoverUrl(url.replace(/\/\d+x\d+bb\./, "/600x600bb."));
}

export function openLibraryCover(coverId: number | string | undefined | null): string | null {
  if (!coverId) return null;
  return sanitizeCoverUrl(`https://covers.openlibrary.org/b/id/${coverId}-L.jpg?default=false`);
}

export function openLibraryIsbnCover(isbn: string | undefined | null): string | null {
  if (!isbn) return null;
  const clean = isbn.replace(/[^0-9Xx]/g, "");
  if (clean.length < 10) return null;
  return sanitizeCoverUrl(`https://covers.openlibrary.org/b/isbn/${clean}-L.jpg?default=false`);
}

function coverRank(url: string): number {
  if (url.includes("google")) return 0;
  if (url.includes("mzstatic.com")) return 1;
  return 2;
}

export function uniqueCovers(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const url of urls) {
    const clean = sanitizeCoverUrl(url);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.sort((a, b) => coverRank(a) - coverRank(b));
}

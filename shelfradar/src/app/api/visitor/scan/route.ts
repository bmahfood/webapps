import { json, requireUnlocked } from "@/lib/auth";
import { isFutureRelease, isUpcomingOrNew } from "@/lib/catalog";
import { assertScanAllowed, cachedDiscover, capAuthors } from "@/lib/scan-guard";

export async function POST(request: Request) {
  const access = await requireUnlocked(request);
  if (access instanceof Response) return access;
  const body = (await request.json().catch(() => ({}))) as { authors?: string[] };
  const authors = capAuthors(
    [...new Set((body.authors || []).map((name) => name.trim().slice(0, 80)).filter(Boolean))],
  );
  if (!authors.length) return json({ error: "Add at least one author before scanning." }, 400);
  try {
    await assertScanAllowed(access.role === "owner" ? `owner:${access.sub}` : access.sub);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Scan limit reached." }, 429);
  }

  const books = [];
  for (const author of authors) {
    const works = await cachedDiscover(author);
    for (const work of works) {
      books.push({
        workKey: work.workKey,
        title: work.title,
        author: work.author,
        publishedDate: work.publishedDate,
        publishedYear: work.publishedYear,
        language: work.language,
        coverUrls: work.coverUrls,
        isUpcoming: isUpcomingOrNew(work),
        isFuture: isFutureRelease(work),
        libbyUrl: `https://libbyapp.com/search/locate/search/query-${encodeURIComponent(`${work.title} ${work.author}`)}/page-1`,
        preorderUrl: isFutureRelease(work)
          ? `https://books.apple.com/us/search?term=${encodeURIComponent(`${work.title} ${work.author}`)}`
          : null,
      });
    }
  }
  return json({ books, scannedAt: new Date().toISOString(), authors });
}

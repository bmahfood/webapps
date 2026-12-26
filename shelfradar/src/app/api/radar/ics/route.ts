import { requireViewer } from "@/lib/auth";
import { getShelf, weeklyIcs } from "@/lib/shelf";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const shelf = await getShelf(viewer.sub, viewer);
  const body = weeklyIcs(shelf.authors.map((author) => author.name));
  return new Response(body, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'attachment; filename="ShelfRadar-Weekly-Check.ics"',
      "cache-control": "private, no-store",
    },
  });
}

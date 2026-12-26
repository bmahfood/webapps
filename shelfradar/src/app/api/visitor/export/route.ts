import ExcelJS from "exceljs";
import { requireUnlocked } from "@/lib/auth";

export async function POST(request: Request) {
  const access = await requireUnlocked(request);
  if (access instanceof Response) return access;
  const body = (await request.json().catch(() => null)) as {
    books?: Array<{ title?: string; author?: string; publishedDate?: string | null; wishlist?: boolean; dismissed?: boolean }>;
    authors?: Array<{ name?: string; active?: boolean }>;
    readBooks?: Array<{ title?: string; author?: string; source?: string | null }>;
  } | null;
  if (!body) return Response.json({ error: "Nothing to export." }, { status: 400 });
  if ((body.books || []).length > 500 || (body.authors || []).length > 80 || (body.readBooks || []).length > 500) {
    return Response.json({ error: "That shelf is too large to export." }, { status: 400 });
  }

  const workbook = new ExcelJS.Workbook();
  const discover = workbook.addWorksheet("Discover");
  discover.columns = [
    { header: "Title", key: "title", width: 36 },
    { header: "Author", key: "author", width: 24 },
    { header: "Published", key: "published", width: 16 },
    { header: "Wish List", key: "wishlist", width: 12 },
  ];
  for (const book of body.books || []) {
    if (!book.title || book.dismissed) continue;
    discover.addRow({
      title: book.title,
      author: book.author || "",
      published: book.publishedDate || "",
      wishlist: book.wishlist ? "Yes" : "",
    });
  }
  const authors = workbook.addWorksheet("Authors");
  authors.columns = [
    { header: "Author", key: "name", width: 28 },
    { header: "Active", key: "active", width: 10 },
  ];
  for (const author of body.authors || []) {
    if (author.name) authors.addRow({ name: author.name, active: author.active === false ? "Paused" : "Yes" });
  }
  const read = workbook.addWorksheet("Already Read");
  read.columns = [
    { header: "Title", key: "title", width: 36 },
    { header: "Author", key: "author", width: 24 },
    { header: "Source", key: "source", width: 18 },
  ];
  for (const book of body.readBooks || []) {
    if (book.title) read.addRow({ title: book.title, author: book.author || "", source: book.source || "" });
  }
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="ShelfRadar-${new Date().toISOString().slice(0, 10)}.xlsx"`,
      "cache-control": "private, no-store",
    },
  });
}

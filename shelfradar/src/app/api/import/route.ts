import { json, requireOwner, requireUnlocked } from "@/lib/auth";
import { parseImportFile, summarizeImport } from "@/lib/import-parse";
import { addAuthor, addReadBook, getShelf } from "@/lib/shelf";

export async function POST(request: Request) {
  const contentType = request.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const viewer = await requireOwner(request);
    if (viewer instanceof Response) return viewer;
    const body = (await request.json().catch(() => ({}))) as {
      confirm?: boolean;
      authors?: string[];
      books?: Array<{ title: string; author: string; isbn?: string }>;
      source?: string;
    };
    if (!body.confirm) return json({ error: "Nothing to confirm." }, 400);
    if ((body.authors || []).length > 40 || (body.books || []).length > 500) {
      return json({ error: "That import is too large. Confirm a smaller batch." }, 400);
    }
    for (const name of body.authors || []) await addAuthor(viewer.sub, name);
    for (const book of body.books || []) {
      if (book.title) await addReadBook(viewer.sub, book.title, book.author || "Unknown Author", body.source || "Import", book.isbn);
    }
    return json(await getShelf(viewer.sub, viewer));
  }

  const unlocked = await requireUnlocked(request);
  if (unlocked instanceof Response) return unlocked;
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Choose a file to import." }, 400);
  if (file.size > 6_000_000) return json({ error: "That file is too large." }, 400);
  const buffer = Buffer.from(await file.arrayBuffer());
  try {
    const rows = await parseImportFile(file.name || "upload.csv", buffer);
    const summary = summarizeImport(rows);
    if (!summary.authors.length && !summary.books.length) {
      return json({ error: "No authors or books were found in that file." }, 400);
    }
    return json({ preview: summary, filename: file.name });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not read that file." }, 400);
  }
}

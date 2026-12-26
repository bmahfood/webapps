import "server-only";
import ExcelJS from "exceljs";
import { sql } from "./db";
import { addAuthor, addReadBook, getShelf, setFlag, setLanguage } from "./shelf";

export async function exportXlsx(userId: string, viewer: { name: string; email: string }): Promise<Buffer> {
  const shelf = await getShelf(userId, viewer);
  const workbook = new ExcelJS.Workbook();
  const discover = workbook.addWorksheet("Discover");
  discover.columns = [
    { header: "Title", key: "title", width: 36 },
    { header: "Author", key: "author", width: 24 },
    { header: "Published", key: "published", width: 16 },
    { header: "Language", key: "language", width: 12 },
    { header: "Wish List", key: "wishlist", width: 12 },
    { header: "Libby Search", key: "libby", width: 50 },
  ];
  for (const book of shelf.books.filter((item) => !item.dismissed)) {
    discover.addRow({
      title: book.title,
      author: book.author,
      published: book.publishedDate || "",
      language: book.language || "",
      wishlist: book.wishlist ? "Yes" : "",
      libby: book.libbyUrl,
    });
  }
  const authors = workbook.addWorksheet("Authors");
  authors.columns = [
    { header: "Author", key: "name", width: 28 },
    { header: "Active", key: "active", width: 10 },
    { header: "Read", key: "read", width: 10 },
  ];
  for (const author of shelf.authors) {
    authors.addRow({ name: author.name, active: author.active ? "Yes" : "Paused", read: author.booksReadCount });
  }
  const read = workbook.addWorksheet("Already Read");
  read.columns = [
    { header: "Title", key: "title", width: 36 },
    { header: "Author", key: "author", width: 24 },
    { header: "Source", key: "source", width: 18 },
  ];
  for (const book of shelf.readBooks) {
    read.addRow({ title: book.title, author: book.author, source: book.source || "" });
  }
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

export async function exportBackup(userId: string, viewer: { name: string; email: string }) {
  const shelf = await getShelf(userId, viewer);
  const flags = await sql<{ work_key: string; wishlist: boolean; dismissed: boolean }>(
    "select work_key, wishlist, dismissed from book_flags where user_id = $1",
    [userId],
  );
  return {
    app: "ShelfRadar",
    version: 2,
    exportedAt: new Date().toISOString(),
    language: shelf.language,
    authors: shelf.authors.map((author) => ({ name: author.name, active: author.active })),
    readBooks: shelf.readBooks.map((book) => ({
      title: book.title,
      author: book.author,
      source: book.source,
    })),
    flags,
    radar: {
      lastCheckedAt: shelf.radar.lastCheckedAt,
      nextCheckAt: shelf.radar.nextCheckAt,
    },
  };
}

export async function restoreBackup(userId: string, payload: unknown): Promise<void> {
  if (!payload || typeof payload !== "object") throw new Error("Backup file is empty.");
  const data = payload as {
    language?: string;
    authors?: Array<{ name?: string; active?: boolean }>;
    readBooks?: Array<{ title?: string; author?: string; source?: string }>;
    flags?: Array<{ work_key?: string; wishlist?: boolean; dismissed?: boolean }>;
  };
  if ((data.authors || []).length > 80 || (data.readBooks || []).length > 500 || (data.flags || []).length > 800) {
    throw new Error("That backup is too large to restore.");
  }
  if (data.language) await setLanguage(userId, data.language);
  for (const author of data.authors || []) {
    if (author.name) await addAuthor(userId, author.name);
  }
  for (const book of data.readBooks || []) {
    if (book.title) await addReadBook(userId, book.title, book.author || "Unknown Author", book.source || "Backup");
  }
  for (const flag of data.flags || []) {
    if (!flag.work_key) continue;
    await setFlag(userId, flag.work_key, {
      wishlist: Boolean(flag.wishlist),
      dismissed: Boolean(flag.dismissed),
    });
  }
}

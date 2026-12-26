import * as cheerio from "cheerio";
import ExcelJS from "exceljs";
import { primaryAuthorName } from "./normalize";

export type ImportedRow = {
  title: string;
  author: string;
  date?: string;
  activity?: string;
  isbn?: string;
};

function asText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "object" && value && "text" in value) {
    return String((value as { text?: unknown }).text ?? "").trim();
  }
  return String(value).trim();
}

function findKey(keys: string[], patterns: string[]): string | undefined {
  return keys.find((key) => patterns.some((pattern) => key.toLowerCase().includes(pattern)));
}

export function rowsFromObjects(rows: Record<string, unknown>[]): ImportedRow[] {
  if (!rows.length) return [];
  const keys = Object.keys(rows[0]);
  const titleCol = findKey(keys, ["title", "book", "work", "name"]);
  const authorCol = findKey(keys, ["author", "creator", "writer"]);
  const dateCol = findKey(keys, ["timestamp", "date", "borrowed", "checkout", "time"]);
  const activityCol = findKey(keys, ["activity", "status", "shelf", "state", "action"]);
  const isbnCol = findKey(keys, ["isbn"]);
  const out: ImportedRow[] = [];
  for (const row of rows) {
    const title = titleCol ? asText(row[titleCol]) : "";
    const author = authorCol ? primaryAuthorName(asText(row[authorCol])) : "";
    if (!title && !author) continue;
    out.push({
      title,
      author,
      date: dateCol ? asText(row[dateCol]) : undefined,
      activity: activityCol ? asText(row[activityCol]) : undefined,
      isbn: isbnCol ? asText(row[isbnCol]) : undefined,
    });
  }
  return out;
}

export function parseLibbyJson(text: string): ImportedRow[] {
  const data = JSON.parse(text) as unknown;
  const timeline = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { timeline?: unknown }).timeline)
      ? ((data as { timeline: unknown[] }).timeline)
      : [];
  const out: ImportedRow[] = [];
  for (const item of timeline) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const titleObj = row.title;
    const title =
      typeof titleObj === "object" && titleObj && "text" in titleObj
        ? asText((titleObj as { text?: unknown }).text)
        : asText(row.title);
    const author = primaryAuthorName(asText(row.author) || asText(row.creator));
    if (!title && !author) continue;
    out.push({
      title,
      author,
      date: asText(row.date) || (row.timestamp ? new Date(Number(row.timestamp)).toISOString() : undefined),
      activity: asText(row.activity),
      isbn: asText(row.isbn),
    });
  }
  return out;
}

export function parseLibbyHtml(html: string): ImportedRow[] {
  const $ = cheerio.load(html);
  const rows: Record<string, unknown>[] = [];
  const headers: string[] = [];
  $("table tr").each((index, tr) => {
    const cells = $(tr)
      .find("th,td")
      .map((_, cell) => $(cell).text().trim())
      .get();
    if (!cells.length) return;
    if (index === 0 || $(tr).find("th").length) {
      headers.splice(0, headers.length, ...cells.map((cell) => cell.toLowerCase()));
      return;
    }
    const obj: Record<string, unknown> = {};
    cells.forEach((cell, i) => {
      obj[headers[i] || `col${i}`] = cell;
    });
    rows.push(obj);
  });
  return rowsFromObjects(rows);
}

export function parseCsv(text: string): ImportedRow[] {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const parseLine = (line: string): string[] => {
    const cells: string[] = [];
    let current = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (quoted) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i++;
        } else if (ch === '"') {
          quoted = false;
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === ",") {
        cells.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current);
    return cells;
  };
  const headers = parseLine(lines[0]).map((h) => h.trim());
  const rows = lines.slice(1).map((line) => {
    const cells = parseLine(line);
    const obj: Record<string, unknown> = {};
    headers.forEach((header, i) => {
      obj[header] = cells[i] ?? "";
    });
    return obj;
  });
  return rowsFromObjects(rows);
}

export async function parseSpreadsheet(buffer: Buffer): Promise<ImportedRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const rows: Record<string, unknown>[] = [];
  let headers: string[] = [];
  sheet.eachRow((row, rowNumber) => {
    const values = (row.values as unknown[]).slice(1).map((value) => asText(value));
    if (rowNumber === 1) {
      headers = values.map((value) => value.toLowerCase());
      return;
    }
    const obj: Record<string, unknown> = {};
    headers.forEach((header, i) => {
      obj[header] = values[i] ?? "";
    });
    rows.push(obj);
  });
  return rowsFromObjects(rows);
}

export async function parseImportFile(filename: string, buffer: Buffer): Promise<ImportedRow[]> {
  const lower = filename.toLowerCase();
  const text = buffer.toString("utf8");
  if (lower.endsWith(".json") || text.trim().startsWith("{") || text.trim().startsWith("[")) {
    try {
      return parseLibbyJson(text);
    } catch {
      if (lower.endsWith(".json")) throw new Error("Could not read that JSON file.");
    }
  }
  if (lower.endsWith(".html") || lower.endsWith(".htm") || /<table/i.test(text)) {
    return parseLibbyHtml(text);
  }
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    return parseCsv(text);
  }
  if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
    return parseSpreadsheet(buffer);
  }
  try {
    return parseCsv(text);
  } catch {
    throw new Error("Unsupported file type. Upload Libby JSON, CSV, HTML, or Excel.");
  }
}

export function summarizeImport(rows: ImportedRow[]) {
  const authors = new Map<string, { name: string; count: number }>();
  const books: ImportedRow[] = [];
  for (const row of rows) {
    if (row.author) {
      const key = row.author.toLowerCase();
      const current = authors.get(key) || { name: row.author, count: 0 };
      if (row.title) current.count += 1;
      authors.set(key, current);
    }
    const activity = (row.activity || "").toLowerCase();
    const skipRead =
      activity.includes("hold") ||
      activity.includes("wish") ||
      (activity.includes("track") && !activity.includes("read"));
    if (row.title && !skipRead) books.push(row);
  }
  return {
    authors: [...authors.values()].sort((a, b) => b.count - a.count),
    books,
  };
}

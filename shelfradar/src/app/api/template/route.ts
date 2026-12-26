import ExcelJS from "exceljs";
import { requireUnlocked } from "@/lib/auth";

export async function GET(request: Request) {
  const viewer = await requireUnlocked(request);
  if (viewer instanceof Response) return viewer;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("ShelfRadar Import");
  sheet.columns = [
    { header: "Author", key: "author", width: 24 },
    { header: "Book Title", key: "title", width: 32 },
    { header: "Status", key: "status", width: 16 },
  ];
  sheet.addRows([
    { author: "Emily Henry", title: "Book Lovers", status: "Read" },
    { author: "Andy Weir", title: "The Martian", status: "Read" },
    { author: "Brandon Sanderson", title: "", status: "Track Author" },
  ]);
  const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
  return new Response(new Uint8Array(buffer), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="ShelfRadar-Sample-Template.xlsx"',
      "cache-control": "private, no-store",
    },
  });
}

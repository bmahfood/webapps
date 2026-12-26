import { json, requireViewer } from "@/lib/auth";
import { exportBackup, restoreBackup } from "@/lib/backup";
import { getShelf } from "@/lib/shelf";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const backup = await exportBackup(viewer.sub, viewer);
  return new Response(JSON.stringify(backup, null, 2), {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `attachment; filename="ShelfRadar-backup-${new Date().toISOString().slice(0, 10)}.json"`,
      "cache-control": "private, no-store",
    },
  });
}

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const payload = await request.json().catch(() => null);
  try {
    await restoreBackup(viewer.sub, payload);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not restore backup." }, 400);
  }
  return json(await getShelf(viewer.sub, viewer));
}

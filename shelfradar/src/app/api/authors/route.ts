import { json, requireViewer } from "@/lib/auth";
import { addAuthor, getShelf, removeAuthor, setAuthorActive } from "@/lib/shelf";

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const body = (await request.json().catch(() => ({}))) as { name?: string };
  try {
    await addAuthor(viewer.sub, body.name || "");
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not add author." }, 400);
  }
  return json(await getShelf(viewer.sub, viewer));
}

export async function PATCH(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const body = (await request.json().catch(() => ({}))) as { id?: string; active?: boolean };
  if (!body.id) return json({ error: "Missing author." }, 400);
  await setAuthorActive(viewer.sub, body.id, body.active !== false);
  return json(await getShelf(viewer.sub, viewer));
}

export async function DELETE(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const body = (await request.json().catch(() => ({}))) as { id?: string };
  if (!body.id) return json({ error: "Missing author." }, 400);
  await removeAuthor(viewer.sub, body.id);
  return json(await getShelf(viewer.sub, viewer));
}

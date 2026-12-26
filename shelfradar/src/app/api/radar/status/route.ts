import { json, requireViewer } from "@/lib/auth";
import { getShelf } from "@/lib/shelf";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const shelf = await getShelf(viewer.sub, viewer);
  return json({ radar: shelf.radar });
}

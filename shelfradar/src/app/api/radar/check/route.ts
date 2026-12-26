import { json, requireViewer } from "@/lib/auth";
import { getShelf, runRadarCheck } from "@/lib/shelf";

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const body = (await request.json().catch(() => ({}))) as { trigger?: "manual" | "auto" | "initial" };
  try {
    await runRadarCheck(viewer.sub, body.trigger || "manual");
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Radar scan failed." }, 400);
  }
  return json(await getShelf(viewer.sub, viewer));
}

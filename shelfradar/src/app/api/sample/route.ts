import { json, requireViewer } from "@/lib/auth";
import { getShelf, loadSample, runRadarCheck } from "@/lib/shelf";

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  await loadSample(viewer.sub);
  try {
    await runRadarCheck(viewer.sub, "initial");
  } catch (error) {
    return json(
      {
        ...(await getShelf(viewer.sub, viewer)),
        warning: error instanceof Error ? error.message : "Sample loaded, but the scan failed.",
      },
      200,
    );
  }
  return json(await getShelf(viewer.sub, viewer));
}

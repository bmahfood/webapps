import { json, requireViewer } from "@/lib/auth";
import { getShelf, maybeAutoCheck, setLanguage } from "@/lib/shelf";

export async function GET(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const url = new URL(request.url);
  if (url.searchParams.get("auto") === "1") {
    try {
      await maybeAutoCheck(viewer.sub);
    } catch {
      // Surface the shelf even if the automatic scan fails.
    }
  }
  return json(await getShelf(viewer.sub, { name: viewer.name, email: viewer.email }));
}

export async function PATCH(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const body = (await request.json().catch(() => ({}))) as { language?: string };
  if (body.language) await setLanguage(viewer.sub, body.language);
  return json(await getShelf(viewer.sub, { name: viewer.name, email: viewer.email }));
}

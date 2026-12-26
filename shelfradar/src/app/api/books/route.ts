import { json, requireViewer } from "@/lib/auth";
import { addReadBook, getShelf, markRead, removeReadBook, setFlag } from "@/lib/shelf";

export async function POST(request: Request) {
  const viewer = await requireViewer(request);
  if (viewer instanceof Response) return viewer;
  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    workKey?: string;
    title?: string;
    author?: string;
    id?: string;
    wishlist?: boolean;
    dismissed?: boolean;
  };
  try {
    if (body.action === "read" && body.workKey) await markRead(viewer.sub, body.workKey);
    else if (body.action === "wishlist" && body.workKey) {
      await setFlag(viewer.sub, body.workKey, { wishlist: Boolean(body.wishlist) });
    } else if (body.action === "dismiss" && body.workKey) {
      await setFlag(viewer.sub, body.workKey, { dismissed: body.dismissed !== false });
    } else if (body.action === "log") {
      await addReadBook(viewer.sub, body.title || "", body.author || "", "Manual");
    } else if (body.action === "unread" && body.id) {
      await removeReadBook(viewer.sub, body.id);
    } else {
      return json({ error: "Unknown book action." }, 400);
    }
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not update book." }, 400);
  }
  return json(await getShelf(viewer.sub, viewer));
}

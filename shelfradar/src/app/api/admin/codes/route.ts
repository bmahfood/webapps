import { json, requireOwner } from "@/lib/auth";
import { createCode, listCodes, setCodeDisabled } from "@/lib/unlock";

export async function GET(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  return json({ codes: await listCodes() });
}

export async function POST(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const body = (await request.json().catch(() => ({}))) as {
    code?: string;
    label?: string;
    maxUses?: number | null;
  };
  try {
    const created = await createCode(body);
    return json({ codes: await listCodes(), created });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "Could not create that code." }, 400);
  }
}

export async function PATCH(request: Request) {
  const owner = await requireOwner(request);
  if (owner instanceof Response) return owner;
  const body = (await request.json().catch(() => ({}))) as { id?: string; disabled?: boolean };
  if (!body.id) return json({ error: "Missing code." }, 400);
  await setCodeDisabled(body.id, body.disabled !== false);
  return json({ codes: await listCodes() });
}

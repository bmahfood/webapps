import "server-only";
import { getIdentity } from "../../cursor/identity.js";
import { sql } from "./db";
import { codeStillValid } from "./unlock";
import { readAdminOrVisitor } from "./unlock-session";

export type Viewer = {
  sub: string;
  name: string;
  email: string;
  stage?: string;
  kind: string;
  role: "owner" | "visitor";
};

export function json(data: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(data, {
    status,
    headers: { "cache-control": "private, no-store", ...headers },
  });
}

function shelfKey(identity: { sub: string; stage?: string }): string {
  return identity.stage === "preview" ? `preview:${identity.sub}` : identity.sub;
}

async function rememberOwner(sub: string): Promise<void> {
  await sql(
    `insert into app_kv (key, value) values ('owner_sub', $1)
     on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [sub],
  );
}

export async function resolveOwnerSub(): Promise<string> {
  const saved = await sql<{ value: string }>("select value from app_kv where key = 'owner_sub'");
  if (saved[0]?.value) return saved[0].value;
  const shelves = await sql<{ user_id: string }>(
    "select user_id from shelves where user_id not like 'preview:%' order by updated_at desc",
  );
  if (shelves[0]?.user_id) {
    await rememberOwner(shelves[0].user_id);
    return shelves[0].user_id;
  }
  return "owner:admin";
}

export async function readAccess(request: Request): Promise<Viewer | null> {
  const identity = await getIdentity(request);
  if (identity.verified && identity.kind === "person") {
    const stage = "stage" in identity ? String(identity.stage ?? "") : "";
    const sub = shelfKey({ sub: identity.sub, stage });
    if (stage !== "preview") await rememberOwner(sub);
    return {
      sub,
      name: identity.name || "Reader",
      email: identity.email || "",
      stage,
      kind: identity.kind,
      role: "owner",
    };
  }

  const session = await readAdminOrVisitor(request);
  if (!session) return null;
  if (session.role === "admin") {
    return {
      sub: await resolveOwnerSub(),
      name: "Owner",
      email: "",
      kind: "admin",
      role: "owner",
    };
  }
  if (session.codeId && !(await codeStillValid(session.codeId))) return null;
  return {
    sub: `visitor:${session.sid}`,
    name: "Guest",
    email: "",
    kind: "visitor",
    role: "visitor",
  };
}

export async function requireOwner(request: Request): Promise<Viewer | Response> {
  const access = await readAccess(request);
  if (!access || access.role !== "owner") return json({ error: "Owner access required." }, 401);
  return access;
}

export async function requireUnlocked(request: Request): Promise<Viewer | Response> {
  const access = await readAccess(request);
  if (!access) return json({ error: "Unlock ShelfRadar to continue." }, 401);
  return access;
}

export async function requireViewer(request: Request): Promise<Viewer | Response> {
  return requireOwner(request);
}

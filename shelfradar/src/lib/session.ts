import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { sql } from "./db";

export type SessionRole = "visitor" | "admin";

export type AppSession = {
  role: SessionRole;
  sid: string;
  codeId?: string;
  exp: number;
};

const COOKIE = "shelfradar_session";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function published(): boolean {
  return (process.env.CURSOR_APP_ID?.trim() ?? "") !== "";
}

export function adminSecret(): string {
  const fromEnv = process.env.SHELFRADAR_ADMIN_SECRET?.trim() ?? "";
  if (fromEnv) return fromEnv;
  return published() ? "" : "local-admin";
}

export function starterCode(): string {
  const fromEnv = process.env.SHELFRADAR_STARTER_CODE?.trim() ?? "";
  if (fromEnv) return normalizeCode(fromEnv);
  return published() ? "" : "LOCAL-FRIENDS";
}

export function normalizeCode(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function secretsMatch(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  return safeEqual(provided, expected);
}

async function signingKey(): Promise<string> {
  const rows = await sql<{ value: string }>("select value from app_kv where key = $1", ["session_signing_key"]);
  if (rows[0]?.value) return rows[0].value;
  const value = randomBytes(32).toString("hex");
  await sql(
    `insert into app_kv (key, value) values ($1, $2)
     on conflict (key) do nothing`,
    ["session_signing_key", value],
  );
  const again = await sql<{ value: string }>("select value from app_kv where key = $1", ["session_signing_key"]);
  return again[0]?.value || value;
}

export async function signSession(session: AppSession): Promise<string> {
  const body = Buffer.from(JSON.stringify(session)).toString("base64url");
  const sig = createHmac("sha256", await signingKey()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

export async function readSession(request: Request): Promise<AppSession | null> {
  const cookie = request.headers.get("cookie") || "";
  const match = cookie.match(/(?:^|;\s*)shelfradar_session=([^;]+)/);
  if (!match) return null;
  const raw = decodeURIComponent(match[1]);
  const [body, sig] = raw.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", await signingKey()).update(body).digest("base64url");
  if (!secretsMatch(sig, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AppSession;
    if (!session?.role || !session.sid || session.exp < Date.now()) return null;
    if (session.role !== "visitor" && session.role !== "admin") return null;
    return session;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string): string {
  const secure = published() ? "; Secure" : "";
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(WEEK_MS / 1000)}${secure}`;
}

export function clearSessionCookie(): string {
  const secure = published() ? "; Secure" : "";
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export function newSession(role: SessionRole, codeId?: string): AppSession {
  return { role, sid: randomBytes(16).toString("hex"), codeId, exp: Date.now() + WEEK_MS };
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") || "";
  const first = forwarded.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip") || "unknown";
}

import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import { sql } from "./db";
import { clientIp, normalizeCode, secretsMatch, starterCode } from "./session";

export type UnlockCode = {
  id: string;
  code: string;
  label: string;
  maxUses: number | null;
  useCount: number;
  disabled: boolean;
  createdAt: string;
};

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const ATTEMPT_LIMIT = 8;

function randomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export async function ensureStarterCode(): Promise<void> {
  const code = starterCode();
  if (!code) return;
  await sql(
    `insert into unlock_codes (id, code, label, max_uses)
     values ($1, $2, $3, null)
     on conflict (code) do nothing`,
    ["starter", code, "Starter"],
  );
}

export async function tooManyAttempts(request: Request): Promise<boolean> {
  const ip = clientIp(request);
  const since = new Date(Date.now() - ATTEMPT_WINDOW_MS).toISOString();
  const rows = await sql<{ n: string }>(
    "select count(*)::text as n from unlock_attempts where ip = $1 and created_at > $2",
    [ip, since],
  );
  return Number(rows[0]?.n || 0) >= ATTEMPT_LIMIT;
}

export async function recordAttempt(request: Request): Promise<void> {
  await sql("insert into unlock_attempts (id, ip) values ($1, $2)", [randomUUID(), clientIp(request)]);
}

export async function findActiveCode(raw: string): Promise<UnlockCode | null> {
  await ensureStarterCode();
  const code = normalizeCode(raw);
  if (!code) return null;
  const rows = await sql<{
    id: string;
    code: string;
    label: string;
    max_uses: number | null;
    use_count: number;
    disabled: boolean;
    created_at: string | Date;
  }>("select * from unlock_codes where code = $1", [code]);
  const row = rows[0];
  if (!row || row.disabled) return null;
  if (row.max_uses !== null && row.use_count >= row.max_uses) return null;
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    maxUses: row.max_uses,
    useCount: row.use_count,
    disabled: row.disabled,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function codeStillValid(codeId: string): Promise<boolean> {
  const rows = await sql<{ disabled: boolean }>(
    "select disabled from unlock_codes where id = $1",
    [codeId],
  );
  const row = rows[0];
  return Boolean(row && !row.disabled);
}

export async function getCodeById(codeId: string): Promise<UnlockCode | null> {
  const rows = await sql<{
    id: string;
    code: string;
    label: string;
    max_uses: number | null;
    use_count: number;
    disabled: boolean;
    created_at: string | Date;
  }>("select * from unlock_codes where id = $1", [codeId]);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    label: row.label,
    maxUses: row.max_uses,
    useCount: row.use_count,
    disabled: row.disabled,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function redeemCode(id: string): Promise<void> {
  await sql("update unlock_codes set use_count = use_count + 1 where id = $1", [id]);
}

export async function listCodes(): Promise<UnlockCode[]> {
  await ensureStarterCode();
  const rows = await sql<{
    id: string;
    code: string;
    label: string;
    max_uses: number | null;
    use_count: number;
    disabled: boolean;
    created_at: string | Date;
  }>("select * from unlock_codes order by created_at desc");
  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    label: row.label,
    maxUses: row.max_uses,
    useCount: row.use_count,
    disabled: row.disabled,
    createdAt: new Date(row.created_at).toISOString(),
  }));
}

export async function createCode(input: {
  code?: string;
  label?: string;
  maxUses?: number | null;
}): Promise<UnlockCode> {
  const code = normalizeCode(input.code || randomCode());
  if (!/^[A-Z0-9-]{4,32}$/.test(code)) throw new Error("Use 4 to 32 letters, numbers, or hyphens.");
  const maxUses = input.maxUses === undefined || input.maxUses === null ? null : Number(input.maxUses);
  if (maxUses !== null && (!Number.isFinite(maxUses) || maxUses < 1)) {
    throw new Error("Max uses must be at least 1, or left blank for unlimited.");
  }
  const id = randomUUID();
  try {
    await sql(
      `insert into unlock_codes (id, code, label, max_uses) values ($1, $2, $3, $4)`,
      [id, code, (input.label || "").trim().slice(0, 80), maxUses],
    );
  } catch {
    throw new Error("That unlock code already exists.");
  }
  const created = (await listCodes()).find((item) => item.id === id);
  if (!created) throw new Error("Could not create that code.");
  return created;
}

export async function setCodeDisabled(id: string, disabled: boolean): Promise<void> {
  await sql("update unlock_codes set disabled = $2 where id = $1", [id, disabled]);
}

export function adminSecretMatches(provided: string, expected: string): boolean {
  return secretsMatch(provided, expected);
}

import { json } from "@/lib/auth";
import { adminSecret, newSession, normalizeCode, readSession, sessionCookie, signSession } from "@/lib/session";
import {
  adminSecretMatches,
  codeStillValid,
  findActiveCode,
  getCodeById,
  recordAttempt,
  redeemCode,
  tooManyAttempts,
} from "@/lib/unlock";

export async function POST(request: Request) {
  if (await tooManyAttempts(request)) {
    return json({ ok: false, error: "Too many unlock attempts. Try again in a few minutes." });
  }
  const body = (await request.json().catch(() => ({}))) as { code?: string; adminSecret?: string };
  const admin = (body.adminSecret || "").trim();
  if (admin) {
    if (!adminSecretMatches(admin, adminSecret())) {
      await recordAttempt(request);
      return json({ ok: false, error: "That admin secret did not match." });
    }
    const token = await signSession(newSession("admin"));
    return json({ unlocked: true, role: "owner" }, 200, { "set-cookie": sessionCookie(token) });
  }

  const code = normalizeCode(body.code || "");
  const existing = await readSession(request);
  if (existing?.role === "visitor" && existing.codeId && (await codeStillValid(existing.codeId))) {
    const current = await getCodeById(existing.codeId);
    if (current && current.code === code) {
      const token = await signSession(newSession("visitor", current.id));
      return json({ unlocked: true, role: "visitor" }, 200, { "set-cookie": sessionCookie(token) });
    }
  }
  const match = await findActiveCode(code);
  if (!match) {
    await recordAttempt(request);
    return json({ ok: false, error: "That unlock code is not valid." });
  }
  await redeemCode(match.id);
  const token = await signSession(newSession("visitor", match.id));
  return json({ unlocked: true, role: "visitor" }, 200, { "set-cookie": sessionCookie(token) });
}

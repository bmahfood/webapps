import { json, readAccess } from "@/lib/auth";

export async function GET(request: Request) {
  const access = await readAccess(request);
  if (!access) return json({ unlocked: false, role: null });
  return json({
    unlocked: true,
    role: access.role,
    name: access.name,
  });
}

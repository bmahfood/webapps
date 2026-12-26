import "server-only";
import { readSession, type AppSession } from "./session";

export async function readAdminOrVisitor(request: Request): Promise<AppSession | null> {
  return readSession(request);
}

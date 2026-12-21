import { AppError } from "@/server/errors";
import { verifyAuthToken, type AuthTokenPayload, type UserRole } from "./jwt";

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(\S+)$/i);
  return match ? match[1] : null;
}

export async function requireAuth(request: Request): Promise<AuthTokenPayload> {
  const token = extractBearerToken(request);
  if (!token) {
    throw new AppError(401, "UNAUTHORIZED", "Missing or malformed Authorization Bearer token");
  }
  try {
    return await verifyAuthToken(token);
  } catch {
    throw new AppError(401, "UNAUTHORIZED", "Invalid or expired authentication token");
  }
}

export async function requireRole(request: Request, role: UserRole): Promise<AuthTokenPayload> {
  const user = await requireAuth(request);
  if (user.role !== role) {
    throw new AppError(403, "FORBIDDEN", `Requires ${role} role`);
  }
  return user;
}

export function requireAdmin(request: Request): Promise<AuthTokenPayload> {
  return requireRole(request, "ADMIN");
}

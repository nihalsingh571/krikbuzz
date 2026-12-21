import { signupSchema } from "@/lib/validation/auth";
import { signAuthToken } from "@/server/auth/jwt";
import { hashPassword } from "@/server/auth/password";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/signup
 * Body: { email, password, name }
 * Response: { token, user: { id, email, name, role, createdAt } }
 *
 * Role is always hardcoded to FAN; client-supplied roles are rejected by Zod `.strict()`.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const input = signupSchema.parse(body);
    const db = getDb();

    const existing = await db.user.findUnique({ where: { email: input.email } });
    if (existing) {
      throw new AppError(409, "EMAIL_EXISTS", "An account with this email already exists");
    }

    const passwordHash = await hashPassword(input.password);
    const user = await db.user.create({
      data: {
        email: input.email,
        name: input.name,
        passwordHash,
        role: "FAN",
      },
      select: { id: true, email: true, name: true, role: true, createdAt: true },
    });

    const token = await signAuthToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    return Response.json({ token, user }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

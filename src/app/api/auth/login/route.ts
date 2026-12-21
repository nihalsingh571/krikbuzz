import { loginSchema } from "@/lib/validation/auth";
import { signAuthToken } from "@/server/auth/jwt";
import { verifyPassword } from "@/server/auth/password";
import { getDb } from "@/server/db";
import { AppError, errorResponse } from "@/server/errors";

export const dynamic = "force-dynamic";

/**
 * POST /api/auth/login
 * Body: { email, password }
 * Response: { token, user: { id, email, name, role, createdAt } }
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const input = loginSchema.parse(body);
    const db = getDb();

    const user = await db.user.findUnique({
      where: { email: input.email },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        passwordHash: true,
        createdAt: true,
      },
    });

    if (!user || !(await verifyPassword(input.password, user.passwordHash))) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const token = await signAuthToken({
      sub: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
    });

    return Response.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        createdAt: user.createdAt,
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
}

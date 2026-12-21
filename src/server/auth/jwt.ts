import { SignJWT, jwtVerify } from "jose";

export type UserRole = "FAN" | "ADMIN";

export interface AuthTokenPayload {
  sub: string;
  email: string;
  name: string;
  role: UserRole;
}

const ISSUER = "krikbuzz-live";
const DEFAULT_EXPIRY = "7d";

function getSecretKey(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET must be set to a string of at least 16 characters");
  }
  return new TextEncoder().encode(secret);
}

export async function signAuthToken(
  payload: AuthTokenPayload,
  expiresIn: string = DEFAULT_EXPIRY,
): Promise<string> {
  return new SignJWT({
    email: payload.email,
    name: payload.name,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getSecretKey());
}

export async function verifyAuthToken(token: string): Promise<AuthTokenPayload> {
  const { payload } = await jwtVerify(token, getSecretKey(), {
    issuer: ISSUER,
    algorithms: ["HS256"],
  });

  const sub = payload.sub;
  const email = payload.email;
  const name = payload.name;
  const role = payload.role;

  if (
    typeof sub !== "string" ||
    typeof email !== "string" ||
    typeof name !== "string" ||
    (role !== "FAN" && role !== "ADMIN")
  ) {
    throw new Error("Invalid token claims");
  }

  return { sub, email, name, role };
}

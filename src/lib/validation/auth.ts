import { z } from "zod";

/**
 * Auth validation schemas.
 * Notice `role` is deliberately NOT present (and Zod strips unknown keys by
 * default, or `.strict()` rejects them) so clients can never self-assign ADMIN.
 */
export const signupSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(8, "Password must be at least 8 characters").max(128),
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email().max(254),
    password: z.string().min(1, "Password is required").max(128),
  })
  .strict();

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;

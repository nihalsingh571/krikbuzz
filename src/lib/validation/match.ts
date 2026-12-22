import { z } from "zod";

export const matchIdSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{1,64}$/, "Invalid match id");

export const sinceQuerySchema = z.coerce.number().int().min(0).default(0);

export const predictionBucketSchema = z.enum(["0-5", "6-10", "11+"]);

export const createPredictionSchema = z
  .object({
    innings: z.union([z.literal(1), z.literal(2)]),
    over: z.number().int().min(1).max(20),
    bucket: predictionBucketSchema,
  })
  .strict();

export const createChatSchema = z
  .object({
    text: z
      .string()
      .trim()
      .min(1, "Message cannot be empty")
      .max(300, "Message must be 300 characters or fewer"),
  })
  .strict();

export const simulateActionSchema = z
  .object({
    action: z.enum(["start", "pause", "reset-cycle", "step"]).default("step"),
  })
  .strict();

export const askMatchSchema = z
  .object({
    question: z
      .string()
      .trim()
      .min(2, "Question is too short")
      .max(400, "Question must be 400 characters or fewer"),
  })
  .strict();

export type PredictionBucketInput = z.infer<typeof predictionBucketSchema>;
export type CreatePredictionInput = z.infer<typeof createPredictionSchema>;
export type CreateChatInput = z.infer<typeof createChatSchema>;
export type SimulateActionInput = z.infer<typeof simulateActionSchema>;

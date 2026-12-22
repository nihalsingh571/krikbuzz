import { z } from "zod";

export const pushSubscriptionSchema = z
  .object({
    endpoint: z.string().url().max(2048).startsWith("https://"),
    expirationTime: z.number().nullable().optional(),
    keys: z
      .object({
        p256dh: z.string().min(16).max(512),
        auth: z.string().min(8).max(256),
      })
      .strict(),
  })
  .strict();

export const pushUnsubscribeSchema = z
  .object({
    endpoint: z.string().url().max(2048),
  })
  .strict();

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionSchema>;

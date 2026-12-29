import { z } from "zod";
import { timestamp } from "./resources";

const email = z
  .email({ error: "Invalid email address." })
  .max(254, "The email address is too long.");

export const profileView = z.strictObject({
  name: z.string().min(1).max(100),
  email,
  createdAt: timestamp,
  role: z.enum(["admin", "operator", "viewer"]),
  workspaceName: z.string().min(1).max(100),
  hasPassword: z.boolean(),
});

export const profileUpdate = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Full name is required.")
    .max(100, "Full name is too long."),
  email: email.transform((value) => value.toLowerCase()),
});

export const profilePasswordUpdate = z.strictObject({
  currentPassword: z
    .string()
    .min(1, "The current password is required.")
    .max(128, "The current password is too long."),
  newPassword: z
    .string()
    .min(12, "The new password must be at least 12 characters long.")
    .max(128, "The new password is too long."),
});

export const profilePasswordResult = z.strictObject({
  changed: z.literal(true),
  otherSessionsRevoked: z.int().min(0),
});

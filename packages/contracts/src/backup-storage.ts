import { z } from "zod";
import { timestamp } from "./resources";

const endpointPattern = /^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
const bucketPattern = /^(?=.{1,63}$)[a-z0-9][a-z0-9.-]*[a-z0-9]$/i;
const caCertificatePattern =
  /-----BEGIN CERTIFICATE-----[\s\S]+-----END CERTIFICATE-----/;

export const backupStorageView = z.strictObject({
  configured: z.boolean(),
  endpoint: z.string().nullable(),
  bucket: z.string().nullable(),
  region: z.string(),
  port: z.int(),
  accessKey: z.string().nullable(),
  hasSecretKey: z.boolean(),
  caCert: z.string().nullable(),
  updatedAt: timestamp.nullable(),
});

export const backupStorageUpdate = z
  .strictObject({
    endpoint: z.string().trim().min(1).max(253),
    bucket: z.string().trim().min(1).max(63),
    region: z.string().trim().min(1).max(80),
    port: z.int().min(1).max(65535),
    accessKey: z.string().trim().min(1).max(256),
    secretKey: z.string().min(1).max(512).nullable().optional(),
    caCert: z.string().max(32_768).nullable(),
  })
  .superRefine((value, ctx) => {
    if (!endpointPattern.test(value.endpoint))
      ctx.addIssue({
        code: "custom",
        path: ["endpoint"],
        message:
          "The S3 endpoint must be a hostname or IP without scheme or path.",
      });
    if (!bucketPattern.test(value.bucket))
      ctx.addIssue({
        code: "custom",
        path: ["bucket"],
        message: "The S3 bucket name is invalid.",
      });
    const ca = value.caCert?.trim();
    if (ca && !caCertificatePattern.test(ca))
      ctx.addIssue({
        code: "custom",
        path: ["caCert"],
        message: "The S3 CA certificate must be a valid PEM certificate.",
      });
  });

export const backupStorageSaveResult = z.strictObject({
  storage: backupStorageView,
  syncTasksQueued: z.int(),
});

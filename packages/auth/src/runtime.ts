import { database } from "@ha-manager/db";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { authOrigin, readSecret } from "./config";

async function createAuth() {
  const origin = authOrigin();
  const secret = readSecret("BETTER_AUTH_SECRET");
  if (!secret || secret.length < 32)
    throw new Error("Authentication secret is missing or too short");
  return betterAuth({
    appName: "HA Manager",
    baseURL: origin.origin,
    basePath: "/api/v1/auth",
    secret,
    trustedOrigins: [origin.origin],
    database: prismaAdapter(await database(), { provider: "sqlite" }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    advanced: {
      useSecureCookies: origin.protocol === "https:",
      database: { generateId: "uuid" },
    },
    rateLimit: { enabled: true, window: 60, max: 60 },
    logger: { disabled: true },
  });
}

let instance: ReturnType<typeof createAuth> | undefined;

export function authentication(): ReturnType<typeof createAuth> {
  instance ??= createAuth().catch((error: unknown) => {
    instance = undefined;
    throw error;
  });
  return instance;
}

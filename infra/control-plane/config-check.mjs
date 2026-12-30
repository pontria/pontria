import { readFileSync } from "node:fs";

function value(name) {
  const file = process.env[`${name}_FILE`];
  return file ? readFileSync(file, "utf8").trim() : process.env[name]?.trim();
}

try {
  const key = value("HA_MASTER_KEY");
  if (
    !key ||
    !/^[A-Za-z0-9+/]{43}=$/.test(key) ||
    Buffer.from(key, "base64").toString("base64") !== key
  ) {
    throw new Error(
      "HA_MASTER_KEY_FILE or HA_MASTER_KEY must provide 32 bytes in base64.",
    );
  }
  if ((value("BETTER_AUTH_SECRET")?.length ?? 0) < 32) {
    throw new Error(
      "BETTER_AUTH_SECRET_FILE or BETTER_AUTH_SECRET must provide at least 32 characters.",
    );
  }
  const bootstrap = value("HA_BOOTSTRAP_TOKEN");
  if (
    bootstrap !== undefined &&
    bootstrap.length > 0 &&
    bootstrap.length < 32
  ) {
    throw new Error(
      "HA_BOOTSTRAP_TOKEN_FILE or HA_BOOTSTRAP_TOKEN must provide at least 32 characters when set.",
    );
  }
  let origin;
  try {
    origin = new URL(process.env.BETTER_AUTH_URL);
  } catch {
    throw new Error("BETTER_AUTH_URL must be configured.");
  }
  if (
    origin.origin !== process.env.BETTER_AUTH_URL?.replace(/\/$/, "") ||
    (origin.protocol !== "https:" &&
      !(
        origin.protocol === "http:" &&
        ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname)
      ))
  ) {
    throw new Error(
      "BETTER_AUTH_URL must be an HTTPS origin or loopback HTTP origin.",
    );
  }
  if (process.env.DATABASE_URL !== "file:/data/ha-manager.sqlite") {
    throw new Error(
      "DATABASE_URL must be file:/data/ha-manager.sqlite in the container.",
    );
  }
} catch (error) {
  console.error(
    error?.code ? "A required secret file is not readable." : error.message,
  );
  process.exitCode = 1;
}

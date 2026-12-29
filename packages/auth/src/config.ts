import { readFileSync } from "node:fs";

export function readSecret(name: string): string | undefined {
  const filename = process.env[`${name}_FILE`];
  return filename
    ? readFileSync(filename, "utf8").trim()
    : process.env[name]?.trim();
}

export function authOrigin(): URL {
  const raw = process.env.BETTER_AUTH_URL;
  if (!raw) throw new Error("BETTER_AUTH_URL is required");
  const url = new URL(raw);
  if (
    url.protocol !== "https:" &&
    !(
      url.protocol === "http:" &&
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)
    )
  ) {
    throw new Error("HTTPS is required outside loopback");
  }
  if (
    url.pathname !== "/" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error("BETTER_AUTH_URL must be an origin");
  }
  return url;
}

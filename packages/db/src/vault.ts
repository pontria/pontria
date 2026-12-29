import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { readFileSync } from "node:fs";
import { database } from "./database";

type Binding = {
  workspaceId: string;
  secretId: string;
  keyId: string;
  version: number;
};
type Sealed = {
  ciphertext: Uint8Array<ArrayBuffer>;
  nonce: Uint8Array<ArrayBuffer>;
  authTag: Uint8Array<ArrayBuffer>;
};

export function masterKey(): Buffer {
  const filename = process.env.HA_MASTER_KEY_FILE;
  const encoded = filename
    ? readFileSync(filename, "utf8").trim()
    : process.env.HA_MASTER_KEY?.trim();
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded))
    throw new Error("Master key must be 32 bytes in base64");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded)
    throw new Error("Invalid master key encoding");
  return key;
}

function aad(binding: Binding): Buffer {
  return Buffer.from(
    JSON.stringify([
      binding.workspaceId,
      binding.secretId,
      binding.keyId,
      binding.version,
    ]),
  );
}

export function sealSecret(
  value: Uint8Array,
  key: Buffer,
  binding: Binding,
): Sealed {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(aad(binding));
  return {
    nonce: Uint8Array.from(nonce),
    ciphertext: Uint8Array.from(
      Buffer.concat([cipher.update(value), cipher.final()]),
    ),
    authTag: Uint8Array.from(cipher.getAuthTag()),
  };
}

export function openSecret(
  sealed: Sealed,
  key: Buffer,
  binding: Binding,
): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, sealed.nonce);
  decipher.setAAD(aad(binding));
  decipher.setAuthTag(sealed.authTag);
  return Buffer.concat([decipher.update(sealed.ciphertext), decipher.final()]);
}

export function secretRecord(
  workspaceId: string,
  kind: string,
  value: Uint8Array,
) {
  const id = randomUUID();
  const keyId = "primary";
  const version = 1;
  return {
    id,
    workspaceId,
    kind,
    keyId,
    version,
    ...sealSecret(value, masterKey(), {
      secretId: id,
      workspaceId,
      keyId,
      version,
    }),
  };
}

export async function resolveSecret(
  workspaceId: string,
  id: string,
): Promise<Buffer | null> {
  const db = await database();
  const secret = await db.secret.findFirst({ where: { workspaceId, id } });
  if (!secret) return null;
  if (secret.keyId !== "primary")
    throw new Error("Secret key version is unavailable");
  return openSecret(secret, masterKey(), {
    workspaceId,
    secretId: id,
    keyId: secret.keyId,
    version: secret.version,
  });
}

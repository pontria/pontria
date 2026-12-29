import { randomBytes } from "node:crypto";
import { can } from "@ha-manager/auth";
import { expect, it } from "vitest";
import { openSecret, sealSecret } from "../../apps/web/lib/vault";

it("binds encrypted secrets to workspace, resource and key version", () => {
  const key = randomBytes(32);
  const binding = {
    workspaceId: "workspace-a",
    secretId: "secret-a",
    keyId: "key-a",
    version: 1,
  };
  const plaintext = Buffer.from("non-secret test canary");
  const first = sealSecret(plaintext, key, binding);
  const second = sealSecret(plaintext, key, binding);
  expect(Buffer.from(first.ciphertext).includes(plaintext)).toBe(false);
  expect(first.nonce).not.toEqual(second.nonce);
  expect(openSecret(first, key, binding)).toEqual(plaintext);
  expect(() =>
    openSecret(first, key, { ...binding, workspaceId: "workspace-b" }),
  ).toThrow();
  expect(() => openSecret(first, key, { ...binding, version: 2 })).toThrow();
  expect(() => openSecret(first, randomBytes(32), binding)).toThrow();
});

it("limits management endpoints to administrators", () => {
  expect(can("viewer", "workspace:read")).toBe(true);
  expect(can("viewer", "workspace:edit")).toBe(false);
  expect(can("operator", "users:read")).toBe(false);
  expect(can("admin", "workspace:edit")).toBe(true);
});

import { describe, expect, it } from "vitest";
import {
  artifactObjectKey,
  encodeRfc3986,
  s3StorageFingerprint,
} from "../../apps/worker/s3-storage";

describe("S3 artifact storage helpers", () => {
  it("encodes object keys and derives storage fingerprints", () => {
    expect(encodeRfc3986("a b!c*d(e)")).toBe("a%20b%21c%2Ad%28e%29");
    expect(
      artifactObjectKey(
        "1d8f7133-bd56-4689-bdf7-aa69a5a751b0",
        "2e9f7133-bd56-4689-bdf7-aa69a5a751b1",
      ),
    ).toBe(
      "backups/1d8f7133-bd56-4689-bdf7-aa69a5a751b0/2e9f7133-bd56-4689-bdf7-aa69a5a751b1.backup.json",
    );
    const base = {
      endpoint: "backup-tls",
      port: 5443,
      bucket: "ha-s3-lab",
      region: "us-east-1",
    };
    expect(s3StorageFingerprint(base)).toMatch(/^[a-f0-9]{16}$/);
    expect(s3StorageFingerprint({ ...base, bucket: "other-bucket" })).not.toBe(
      s3StorageFingerprint(base),
    );
  });
});

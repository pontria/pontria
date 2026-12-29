import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  addressInNetwork,
  connectHost,
  hostFingerprint,
  parseHostUsage,
  serverDraft,
  sshHostKey,
} from "./transport";

const draft = {
  name: "Lab",
  address: "lab-target",
  port: 22442,
  username: "labssh",
  route: "direct",
  cidr: "192.0.2.0/24",
  failureDomain: "zone-a",
  bastionId: null,
};

describe("SSH target validation", () => {
  it.each([
    { address: "host\nProxyCommand ignored" },
    { address: "-oOption" },
    { username: "user with options" },
    { port: 65536 },
    { route: "bastion" },
    { command: "id" },
  ])("refuses invalid connection input: %j", (patch) => {
    expect(serverDraft.safeParse({ ...draft, ...patch }).success).toBe(false);
  });

  it("accepts minimal server drafts and blank optional fields", () => {
    const { cidr: _cidr, failureDomain: _failureDomain, ...minimal } = draft;
    const parsed = serverDraft.parse(minimal);
    expect(parsed.cidr).toBeUndefined();
    expect(parsed.failureDomain).toBeUndefined();
    expect(
      serverDraft.safeParse({ ...minimal, cidr: "", failureDomain: "" })
        .success,
    ).toBe(true);
  });

  it("requires an explicit in-scope address and excludes internal service targets", () => {
    expect(addressInNetwork("192.0.2.24", "192.0.2.0/24")).toBe(true);
    expect(addressInNetwork("192.0.3.24", "192.0.2.0/24")).toBe(false);
    expect(addressInNetwork("169.254.169.254", "0.0.0.0/0")).toBe(false);
    expect(addressInNetwork("127.0.0.1", "0.0.0.0/0")).toBe(false);
    expect(addressInNetwork("::ffff:127.0.0.1", "::/0")).toBe(false);
    expect(addressInNetwork("2001:db8::2", "2001:db8::/64")).toBe(true);
  });

  it("refuses prohibited connect targets before starting SSH", async () => {
    const result = await connectHost({
      address: "127.0.0.1",
      cidr: "0.0.0.0/0",
      port: 22,
      username: "ha-admin",
      privateKey: Buffer.alloc(0),
    });
    expect(result.code).toBe("E_SSH_ROUTE");
  });

  it("checks the Ed25519 key record and computes the OpenSSH fingerprint", () => {
    const key = Buffer.concat([
      Buffer.from([0, 0, 0, 11]),
      Buffer.from("ssh-ed25519"),
      Buffer.from([0, 0, 0, 32]),
      Buffer.alloc(32, 1),
    ]);
    const value = `ssh-ed25519 ${key.toString("base64")}`;
    expect(hostFingerprint(value)).toBe(
      `SHA256:${createHash("sha256").update(key).digest("base64").replace(/=+$/, "")}`,
    );
    expect(sshHostKey.safeParse(`${value}\nanything`).success).toBe(false);
    expect(sshHostKey.safeParse("ssh-ed25519 YWJj").success).toBe(false);
  });
});

describe("Host usage parsing", () => {
  it("derives CPU, memory and network rates from two /proc samples", () => {
    const sample = parseHostUsage(`A_CPU=1000 800
A_MEM=2048000 1024000
A_NET=1000 2000
A_UP=10.00
B_CPU=1100 850
B_MEM=2048000 512000
B_NET=3048 4048
B_UP=11.00
DONE=usage
`);
    expect(sample).toEqual({
      cpuPercent: 50,
      memoryPercent: 75,
      memoryUsedMiB: 1500,
      memoryTotalMiB: 2000,
      rxBytesPerSec: 2048,
      txBytesPerSec: 2048,
      intervalMs: 1000,
    });
  });

  it("rejects truncated or inverted samples", () => {
    expect(parseHostUsage("DONE=usage\n")).toBeNull();
    expect(
      parseHostUsage(`A_CPU=1100 850
A_MEM=2048000 512000
A_NET=3048 4048
A_UP=11.00
B_CPU=1000 800
B_MEM=2048000 512000
B_NET=1000 2000
B_UP=10.00
DONE=usage
`),
    ).toBeNull();
  });
});

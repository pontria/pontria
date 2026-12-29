import { expect, it } from "vitest";
import { sshRequest, sshResult } from "./index.js";

const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
const context = {
  serverId: id,
  requestId: id,
  deadline: "2026-12-24T12:00:00.000Z",
};

it("only accepts typed operations without free-form commands or paths", () => {
  expect(
    sshRequest.safeParse({ ...context, kind: "inspectHost" }).success,
  ).toBe(true);
  expect(
    sshRequest.safeParse({ ...context, kind: "inspectHost", command: "id" })
      .success,
  ).toBe(false);
  expect(
    sshRequest.safeParse({ ...context, kind: "inspectHostUsage" }).success,
  ).toBe(true);
  expect(
    sshRequest.safeParse({
      ...context,
      kind: "inspectHostUsage",
      command: "id",
    }).success,
  ).toBe(false);
  expect(sshRequest.safeParse({ ...context, kind: "exec" }).success).toBe(
    false,
  );
});

it("requires persistent action identity, revision and digest for writes", () => {
  const request = {
    ...context,
    kind: "stageConfig",
    serviceId: id,
    artifactId: id,
  };
  expect(sshRequest.safeParse(request).success).toBe(false);
  expect(
    sshRequest.safeParse({
      ...request,
      operationId: id,
      actionId: id,
      expectedRevision: 4,
      configurationHash: `sha256:${"a".repeat(64)}`,
    }).success,
  ).toBe(true);
});

it("validates scoped deployment volume purge requests", () => {
  const action = {
    ...context,
    serviceId: id,
    operationId: id,
    actionId: id,
    expectedRevision: 2,
    configurationHash: `sha256:${"a".repeat(64)}`,
    kind: "servicePurgeVolumes",
    volumes: ["ha-1d8f7133bd56-data"],
  };
  expect(sshRequest.safeParse(action).success).toBe(true);
  expect(
    sshRequest.safeParse({ ...action, volumes: ["../outside"] }).success,
  ).toBe(false);
  expect(
    sshRequest.safeParse({
      ...action,
      volumes: ["ha-1d8f7133bd56-data", "ha-1d8f7133bd56-data"],
    }).success,
  ).toBe(false);
  expect(
    sshRequest.safeParse({ ...action, command: "docker volume rm data" })
      .success,
  ).toBe(false);
});

it("requires observed proof for success and preserves uncertain outcomes", () => {
  expect(
    sshResult.safeParse({ state: "confirmed", durationMs: 42 }).success,
  ).toBe(false);
  expect(
    sshResult.safeParse({
      state: "unknown",
      durationMs: 42,
      code: "E_REMOTE_UNKNOWN",
    }).success,
  ).toBe(true);
});

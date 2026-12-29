import { expect, it } from "vitest";
import { managedImportMatchers } from "../../apps/web/lib/import-conflicts";

const clusterId = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
const accessId = "2d8f7133-bd56-4689-bdf7-aa69a5a751b0";
const serviceId = "3d8f7133-bd56-4689-bdf7-aa69a5a751b0";

it("detects containers and volumes managed by the workspace across engines", () => {
  const matchers = managedImportMatchers({
    clusters: [
      { id: clusterId, engine: "pg" },
      { id: clusterId, engine: "redis" },
    ],
    accessPoints: [{ id: accessId }],
    services: [{ id: serviceId }],
    volumes: [
      { name: "ha-1d8f7133bd56-data", lifecycle: "retain" },
      { name: "old-deleted", lifecycle: "deleted" },
    ],
  });

  for (const name of [
    `ha-pg-${clusterId.replaceAll("-", "").slice(0, 12)}-patroni`,
    `ha-pg-${clusterId.replaceAll("-", "").slice(0, 12)}-pg-1-patroni`,
    `ha-rd-${clusterId.replaceAll("-", "").slice(0, 12)}-sentinel-2-sentinel`,
    `ha-ap-${accessId.replaceAll("-", "")}-proxy-1`,
    `ha-svc-${serviceId.replaceAll("-", "").slice(0, 12)}-app-1`,
  ])
    expect(matchers.isManagedContainer(name)).toBe(true);

  for (const name of [
    `ha-pg-${clusterId.replaceAll("-", "").slice(0, 12)}-pg-1-pgdata`,
    `ha-rd-${clusterId.replaceAll("-", "").slice(0, 12)}-redis-1-data`,
    "ha-1d8f7133bd56-data",
  ])
    expect(matchers.isManagedVolume(name)).toBe(true);

  expect(matchers.isWorkspaceVolume("ha-1d8f7133bd56-data")).toBe(true);
  expect(matchers.isWorkspaceVolume("old-deleted")).toBe(false);
  expect(matchers.isManagedVolume("old-deleted")).toBe(false);
  expect(matchers.isManagedContainer("legacy-postgres")).toBe(false);
  expect(matchers.isManagedVolume("legacy-data")).toBe(false);
});

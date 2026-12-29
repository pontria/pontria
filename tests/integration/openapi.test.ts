import { expect, it } from "vitest";
import { createApiClient } from "../../packages/contracts/src/client.js";
import { createOpenApiDocument } from "../../packages/contracts/src/openapi.js";
import {
  acceptedOperation,
  plan,
} from "../../packages/contracts/src/operations.js";

it("publishes the draft and checks the typed client request against it", async () => {
  const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
  const route =
    createOpenApiDocument().paths?.["/api/v1/plans/{id}/apply"]?.post;
  expect(route?.responses).toHaveProperty("202");

  const client = createApiClient({
    baseUrl: "https://example.invalid",
    fetch: async (request) => {
      expect(request.method).toBe("POST");
      expect(request.url).toBe(
        `https://example.invalid/api/v1/plans/${id}/apply`,
      );
      expect(request.headers.get("If-Match")).toBe('"4"');
      expect(request.headers.get("Idempotency-Key")).toBe("example-key");
      return Response.json(
        { operationId: id, statusUrl: `/api/v1/operations/${id}` },
        { status: 202 },
      );
    },
  });
  const result = await client.POST("/api/v1/plans/{id}/apply", {
    params: {
      path: { id },
      header: { "Idempotency-Key": "example-key", "If-Match": '"4"' },
    },
    body: { specHash: `sha256:${"a".repeat(64)}`, baseGeneration: 4 },
  });
  expect(acceptedOperation.parse(result.data).operationId).toBe(id);
});

it("checks the typed service plan request against the published contract", async () => {
  const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
  const client = createApiClient({
    baseUrl: "https://example.invalid",
    fetch: async (request) => {
      expect(request.method).toBe("POST");
      expect(request.url).toBe("https://example.invalid/api/v1/plans");
      expect(request.headers.get("Idempotency-Key")).toBe("service-plan");
      const body = (await request.json()) as { kind?: string };
      expect(body.kind).toBe("service.apply");
      return Response.json(
        {
          planId: id,
          resourceId: id,
          baseGeneration: 1,
          expiresAt: "2026-12-24T12:15:00.000Z",
          specHash: `sha256:${"b".repeat(64)}`,
          topologyDiff: { added: ["web-lab"], removedAfterDrain: [] },
          steps: [
            {
              id: "stage-config",
              dependsOn: [],
              actionKind: "stageConfig",
              safetyClass: "reversible",
            },
          ],
          risks: [],
          blockingChecks: [],
          requiredConfirmation: "approve",
        },
        { status: 201 },
      );
    },
  });
  const result = await client.POST("/api/v1/plans", {
    params: { header: { "Idempotency-Key": "service-plan" } },
    headers: { "Idempotency-Key": "service-plan" },
    body: {
      kind: "service.apply",
      resourceId: id,
      baseGeneration: 1,
      desired: {
        kind: "stateless",
        name: "web-lab",
        serverId: id,
        image: "ha-manager-lab-stateless:1",
        containerPort: 8080,
        publishPort: null,
        bindIp: "127.0.0.1",
        volume: null,
        env: [],
        secrets: [],
        pullPolicy: "never",
        template: null,
      },
    },
  });
  expect(plan.parse(result.data).planId).toBe(id);
});

it("publishes the template catalog and template plan request", async () => {
  const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
  const document = createOpenApiDocument();
  expect(document.paths?.["/api/v1/deployments/templates"]?.get).toBeTruthy();
  expect(
    document.paths?.["/api/v1/deployments/templates/{templateId}/plan"]?.post,
  ).toBeTruthy();
  const client = createApiClient({
    baseUrl: "https://example.invalid",
    fetch: async (request) => {
      expect(request.method).toBe("POST");
      expect(request.url).toBe(
        "https://example.invalid/api/v1/deployments/templates/pgadmin4/plan",
      );
      expect(request.headers.get("Idempotency-Key")).toBe("template-plan");
      const body = (await request.json()) as {
        secrets?: Record<string, string>;
      };
      expect(body.secrets).toEqual({
        PGADMIN_DEFAULT_PASSWORD: "supersecret",
      });
      return Response.json(
        {
          planId: id,
          resourceId: id,
          baseGeneration: 1,
          expiresAt: "2026-12-28T12:15:00.000Z",
          specHash: `sha256:${"b".repeat(64)}`,
          topologyDiff: { added: ["pgadmin4"], removedAfterDrain: [] },
          steps: [
            {
              id: "stage-config",
              dependsOn: [],
              actionKind: "stageConfig",
              safetyClass: "reversible",
            },
          ],
          risks: [],
          blockingChecks: [],
          requiredConfirmation: "approve",
        },
        { status: 201 },
      );
    },
  });
  const result = await client.POST(
    "/api/v1/deployments/templates/{templateId}/plan",
    {
      params: {
        path: { templateId: "pgadmin4" },
        header: { "Idempotency-Key": "template-plan" },
      },
      headers: { "Idempotency-Key": "template-plan" },
      body: {
        resourceId: id,
        baseGeneration: 1,
        name: "pgadmin4",
        serverId: id,
        publishPort: 5050,
        bindIp: "127.0.0.1",
        env: { PGADMIN_DEFAULT_EMAIL: "ops@example.com" },
        secrets: { PGADMIN_DEFAULT_PASSWORD: "supersecret" },
      },
    },
  );
  expect(plan.parse(result.data).planId).toBe(id);
});

it("publishes deployment volume purge routes and typed client requests", async () => {
  const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
  const instant = "2026-12-28T12:15:00.000Z";
  const document = createOpenApiDocument();
  expect(document.paths?.["/api/v1/deployments/{id}"]?.delete).toBeTruthy();
  expect(
    document.paths?.["/api/v1/deployments/{id}/volume-purges"]?.get,
  ).toBeTruthy();
  expect(
    document.paths?.["/api/v1/deployments/{id}/volume-purges"]?.post,
  ).toBeTruthy();
  const client = createApiClient({
    baseUrl: "https://example.invalid",
    fetch: async (request) => {
      expect(request.method).toBe("POST");
      expect(request.url).toBe(
        `https://example.invalid/api/v1/deployments/${id}/volume-purges`,
      );
      expect(await request.json()).toEqual({
        confirmation: "pgadmin4",
        reason: "purge requested from the deployment page",
      });
      return Response.json(
        {
          id,
          deploymentId: id,
          status: "queued",
          reason: "purge requested from the deployment page",
          volumes: [
            {
              serverId: id,
              serverName: "host-1",
              name: "ha-1d8f7133bd56-data",
              lifecycle: "retain",
            },
          ],
          requestedBy: id,
          result: null,
          error: null,
          startedAt: null,
          finishedAt: null,
          createdAt: instant,
          updatedAt: instant,
        },
        { status: 201 },
      );
    },
  });
  const result = await client.POST("/api/v1/deployments/{id}/volume-purges", {
    params: { path: { id } },
    body: {
      confirmation: "pgadmin4",
      reason: "purge requested from the deployment page",
    },
  });
  expect(result.data?.status).toBe("queued");
});

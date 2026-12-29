import { OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import {
  accessChainDraft,
  accessChainResult,
  accessDraft,
  accessView,
} from "./access";
import {
  backupStorageSaveResult,
  backupStorageUpdate,
  backupStorageView,
} from "./backup-storage";
import { clusterView } from "./clusters";
import {
  deploymentView,
  deploymentVolumePurgeRequest,
  deploymentVolumePurgeView,
  networkDraft,
  networkPatch,
  networkView,
  preflightResult,
} from "./deployments";
import {
  exposureGuide,
  exposurePatch,
  exposureVerifyRequest,
  exposureVerifyResponse,
  exposureView,
  manualLbDraft,
} from "./exposures";
import {
  acceptedOperation,
  apiError,
  applyPlan,
  operation,
  operationEvent,
  plan,
  planIntent,
} from "./operations";
import {
  profilePasswordResult,
  profilePasswordUpdate,
  profileUpdate,
  profileView,
} from "./profile";
import { observation, resource, resourceId } from "./resources";
import {
  deploymentTemplatePlanRequest,
  deploymentTemplateView,
} from "./templates";

const json = <T extends z.ZodType>(schema: T) => ({
  "application/json": { schema },
});
const response = <T extends z.ZodType>(description: string, schema: T) => ({
  description,
  content: json(schema),
});

export function createOpenApiDocument(): ReturnType<
  OpenAPIHono["getOpenAPIDocument"]
> {
  const { openAPIRegistry: registry, getOpenAPIDocument } = new OpenAPIHono();
  const error = registry.register("ApiError", apiError);
  registry.register("Resource", resource);
  registry.register("Observation", observation);

  const idempotencyHeader = z
    .string()
    .min(1)
    .max(128)
    .openapi({ description: "Unique per workspace and payload" });
  const errors = {
    400: response("Malformed request", error),
    401: response("Authentication required", error),
    403: response("Permission denied", error),
    409: response("Conflict or idempotency key already used", error),
    412: response("Stale generation", error),
    422: response("Preflight rejected", error),
    429: response("Request limit reached", error),
    503: response("Unavailable", error),
  };

  registry.registerPath({
    method: "get",
    path: "/api/v1/access-points",
    operationId: "listAccessPoints",
    responses: {
      200: response(
        "Access points",
        z.object({
          items: z.array(accessView),
          nextCursor: z.null(),
        }),
      ),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/access-points",
    operationId: "createAccessPoint",
    request: { body: { required: true, content: json(accessDraft) } },
    responses: { 201: response("Access point draft", accessView), ...errors },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/access-points/{id}",
    operationId: "getAccessPoint",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response("Access point", accessView),
      404: response("Access point not found", error),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/access-points/{id}/ca",
    operationId: "getAccessPointCa",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: {
        description: "Public certificate bundle",
        content: { "application/x-pem-file": { schema: z.string() } },
      },
      404: response("Certificate not found", error),
      ...errors,
    },
  });

  registry.registerPath({
    method: "post",
    path: "/api/v1/access-points/chains",
    operationId: "createAccessChain",
    request: { body: { required: true, content: json(accessChainDraft) } },
    responses: {
      201: response("Linked HAProxy and PgBouncer drafts", accessChainResult),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/exposures",
    operationId: "listExposures",
    responses: {
      200: response(
        "Exposures",
        z.object({ items: z.array(exposureView), nextCursor: z.null() }),
      ),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/exposures",
    operationId: "createExposure",
    request: { body: { required: true, content: json(manualLbDraft) } },
    responses: {
      201: response("Exposure configured", exposureView),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/exposures/{id}",
    operationId: "getExposure",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response("Exposure", exposureView),
      404: response("Exposure not found", error),
      ...errors,
    },
  });
  registry.registerPath({
    method: "patch",
    path: "/api/v1/exposures/{id}",
    operationId: "updateExposure",
    request: {
      params: z.object({ id: resourceId }),
      body: { required: true, content: json(exposurePatch) },
    },
    responses: { 200: response("Exposure updated", exposureView), ...errors },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/exposures/{id}/export-guide",
    operationId: "exportExposureGuide",
    request: { params: z.object({ id: resourceId }) },
    responses: { 200: response("Exposure guide", exposureGuide), ...errors },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/exposures/{id}/verify",
    operationId: "verifyExposure",
    request: {
      params: z.object({ id: resourceId }),
      body: { required: true, content: json(exposureVerifyRequest) },
    },
    responses: {
      200: response("Exposure verified", exposureVerifyResponse),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/profile",
    operationId: "getProfile",
    responses: {
      200: response("Current user profile", profileView),
      ...errors,
    },
  });
  registry.registerPath({
    method: "patch",
    path: "/api/v1/profile",
    operationId: "updateProfile",
    request: { body: { required: true, content: json(profileUpdate) } },
    responses: {
      200: response("Updated user profile", profileView),
      ...errors,
    },
  });
  registry.registerPath({
    method: "patch",
    path: "/api/v1/profile/password",
    operationId: "updateProfilePassword",
    request: {
      body: { required: true, content: json(profilePasswordUpdate) },
    },
    responses: {
      200: response("Profile password updated", profilePasswordResult),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/plans",
    operationId: "createPlan",
    request: {
      headers: z.object({ "Idempotency-Key": idempotencyHeader }),
      body: {
        required: true,
        content: json(registry.register("PlanIntent", planIntent)),
      },
    },
    responses: {
      201: response("Plan created", registry.register("Plan", plan)),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/plans/{id}",
    operationId: "getPlan",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response("Immutable plan", registry.register("Plan", plan)),
      404: response("Plan not found", error),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/plans/{id}/apply",
    operationId: "applyPlan",
    request: {
      params: z.object({ id: resourceId }),
      headers: z.object({
        "Idempotency-Key": idempotencyHeader,
        "If-Match": z
          .string()
          .regex(/^"[1-9][0-9]*"$/)
          .openapi({ description: "Quoted base generation ETag" }),
      }),
      body: {
        required: true,
        content: json(registry.register("ApplyPlan", applyPlan)),
      },
    },
    responses: {
      202: response(
        "Operation queued",
        registry.register("AcceptedOperation", acceptedOperation),
      ),
      404: response("Plan not found", error),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/operations",
    operationId: "listOperations",
    responses: {
      200: response("Recent operations", z.array(operation)),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/operations/{id}",
    operationId: "getOperation",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response(
        "Current operation snapshot",
        registry.register("Operation", operation),
      ),
      401: errors[401],
      403: errors[403],
      404: response("Operation not found", error),
      429: errors[429],
      503: errors[503],
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/operations/{id}/events",
    operationId: "streamOperationEvents",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: {
        description: "Server-sent events with Last-Event-ID replay",
        content: {
          "text/event-stream": {
            schema: registry.register("OperationEvent", operationEvent),
          },
        },
      },
      404: response("Operation not found", error),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/operations/{id}/cancel",
    operationId: "cancelOperation",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      202: response("Cancellation requested", operation),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/operations/{id}/resume",
    operationId: "resumeOperation",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      202: response("Operation queued for a new attempt", operation),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/networks",
    operationId: "listNetworks",
    responses: {
      200: response("Workspace networks", z.array(networkView)),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/networks",
    operationId: "createNetwork",
    request: {
      body: { required: true, content: json(networkDraft) },
    },
    responses: {
      201: response("Created network", networkView),
      ...errors,
    },
  });
  registry.registerPath({
    method: "patch",
    path: "/api/v1/networks/{id}",
    operationId: "updateNetwork",
    request: {
      params: z.object({ id: resourceId }),
      body: { required: true, content: json(networkPatch) },
    },
    responses: {
      200: response("Updated network", networkView),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/clusters",
    operationId: "listClusters",
    responses: {
      200: response("PostgreSQL HA clusters", z.array(clusterView)),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/clusters/{id}",
    operationId: "getCluster",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response("Cluster detail", clusterView),
      404: response("Cluster not found", error),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/clusters/{id}/topology",
    operationId: "getClusterTopology",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response("Cluster topology", z.record(z.string(), z.unknown())),
      404: response("Cluster not found", error),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/backup-storage",
    operationId: "getBackupStorage",
    responses: {
      200: response("Backup storage configuration", backupStorageView),
      ...errors,
    },
  });
  registry.registerPath({
    method: "put",
    path: "/api/v1/backup-storage",
    operationId: "updateBackupStorage",
    request: {
      body: { required: true, content: json(backupStorageUpdate) },
    },
    responses: {
      200: response(
        "Updated backup storage configuration",
        backupStorageSaveResult,
      ),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/deployments",
    operationId: "listDeployments",
    responses: {
      200: response("Stateless deployments", z.array(deploymentView)),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/deployments/templates",
    operationId: "listDeploymentTemplates",
    responses: {
      200: response(
        "Versioned deployment templates",
        z.object({ items: z.array(deploymentTemplateView) }),
      ),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/deployments/templates/{templateId}/plan",
    operationId: "planTemplateDeployment",
    request: {
      params: z.object({ templateId: z.string().min(1).max(48) }),
      headers: z.object({ "Idempotency-Key": idempotencyHeader }),
      body: {
        required: true,
        content: json(
          registry.register(
            "DeploymentTemplatePlanRequest",
            deploymentTemplatePlanRequest,
          ),
        ),
      },
    },
    responses: {
      201: response("Plan created", registry.register("Plan", plan)),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/deployments/{id}",
    operationId: "getDeployment",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response("Deployment", deploymentView),
      ...errors,
    },
  });
  registry.registerPath({
    method: "delete",
    path: "/api/v1/deployments/{id}",
    operationId: "deleteDeployment",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      204: { description: "Deployment removed from list" },
      404: response("Deployment not found", error),
      ...errors,
      409: response("Deployment still retained or active", error),
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/deployments/{id}/preflight",
    operationId: "deploymentPreflight",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response("Deployment prerequisites", preflightResult),
      ...errors,
    },
  });
  registry.registerPath({
    method: "get",
    path: "/api/v1/deployments/{id}/volume-purges",
    operationId: "listDeploymentVolumePurges",
    request: { params: z.object({ id: resourceId }) },
    responses: {
      200: response(
        "Deployment volume purge requests",
        z.object({ items: z.array(deploymentVolumePurgeView) }),
      ),
      ...errors,
    },
  });
  registry.registerPath({
    method: "post",
    path: "/api/v1/deployments/{id}/volume-purges",
    operationId: "createDeploymentVolumePurge",
    request: {
      params: z.object({ id: resourceId }),
      body: {
        required: true,
        content: json(
          registry.register(
            "DeploymentVolumePurgeRequest",
            deploymentVolumePurgeRequest,
          ),
        ),
      },
    },
    responses: {
      201: response(
        "Deployment volume purge queued",
        registry.register("DeploymentVolumePurge", deploymentVolumePurgeView),
      ),
      ...errors,
    },
  });

  return getOpenAPIDocument({
    openapi: "3.0.3",
    info: {
      title: "HA Manager",
      version: "0.8.0",
      description:
        "Contracts for plans, operations, deployments, networks, access chains and exposures.",
    },
  });
}

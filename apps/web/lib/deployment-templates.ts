import {
  type DeploymentTemplate,
  type DeploymentTemplatePlanRequest,
  deploymentTemplateById,
  deploymentTemplatePlanRequest,
  resolveDeploymentTemplateInput,
  serviceDesired,
} from "@ha-manager/contracts";
import { secretRecord } from "@ha-manager/db";

type SecretRecord = ReturnType<typeof secretRecord>;
type DesiredSpec = ReturnType<typeof serviceDesired.parse>;

export function findDeploymentTemplate(id: string): DeploymentTemplate | null {
  return deploymentTemplateById(id) ?? null;
}

export function parseTemplatePlanRequest(value: unknown) {
  return deploymentTemplatePlanRequest.safeParse(value);
}

export function prepareTemplateDeployment(input: {
  template: DeploymentTemplate;
  request: DeploymentTemplatePlanRequest;
  workspaceId: string;
  existingDesired: { secrets: { key: string; secretId: string }[] } | null;
}):
  | { ok: false; message: string }
  | {
      ok: true;
      desired: DesiredSpec;
      secretIds: string[];
      records: SecretRecord[];
    } {
  const resolved = resolveDeploymentTemplateInput(
    input.template,
    { env: input.request.env, secrets: input.request.secrets },
    input.existingDesired?.secrets ?? [],
  );
  if (!resolved.ok) return resolved;
  const records = resolved.newSecrets.map((entry) => ({
    key: entry.key,
    record: secretRecord(
      input.workspaceId,
      `deployment-env:${input.template.id}:${entry.key}`,
      Buffer.from(entry.value, "utf8"),
    ),
  }));
  const secrets: { key: string; secretId: string }[] = [];
  for (const field of input.template.env) {
    if (!field.secret) continue;
    const created = records.find((entry) => entry.key === field.key);
    if (created) {
      secrets.push({ key: field.key, secretId: created.record.id });
      continue;
    }
    const kept = resolved.keptSecrets.find((entry) => entry.key === field.key);
    if (!kept)
      return {
        ok: false,
        message: `Enter the secret ${field.label}.`,
      };
    secrets.push({ key: field.key, secretId: kept.secretId });
  }
  const parsed = serviceDesired.safeParse({
    kind: "stateless",
    name: input.request.name,
    serverId: input.request.serverId,
    image: input.template.image,
    containerPort: input.template.containerPort,
    publishPort: input.request.publishPort,
    bindIp: input.request.bindIp,
    volume: input.template.volume
      ? {
          name: input.template.volume.name,
          mountPath: input.template.volume.mountPath,
        }
      : null,
    env: resolved.env,
    secrets,
    pullPolicy: input.template.pullPolicy,
    template: { id: input.template.id, version: input.template.version },
  });
  if (!parsed.success)
    return {
      ok: false,
      message:
        "The template produces an invalid deployment configuration. Check variables and name.",
    };
  return {
    ok: true,
    desired: parsed.data,
    secretIds: records.map((entry) => entry.record.id),
    records: records.map((entry) => entry.record),
  };
}

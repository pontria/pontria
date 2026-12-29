import { describe, expect, it } from "vitest";
import {
  deploymentTemplateById,
  deploymentTemplateCatalog,
  deploymentTemplatePlanRequest,
  hasUnresolvedServiceSecret,
  resolveDeploymentTemplateInput,
  serviceDesired,
  substituteServiceSecretPlaceholder,
} from "../src/index.js";

describe("deployment templates", () => {
  it("ships a small versioned catalog with digest-pinned images", () => {
    expect(deploymentTemplateCatalog.map((template) => template.id)).toEqual([
      "uptime-kuma",
      "adminer",
      "pgadmin4",
      "pgweb",
      "gotify",
      "databasus",
    ]);
    for (const template of deploymentTemplateCatalog) {
      expect(template.version).toBe(1);
      expect(template.defaultBindIp).toBe("127.0.0.1");
      expect(template.pullPolicy).toBe("missing");
      expect(template.image).toMatch(/@sha256:[a-f0-9]{64}$/);
      expect(template.docsUrl).toMatch(/^https:\/\//);
      expect(template.sourceUrl).toMatch(/^https:\/\//);
    }
  });

  it("validates pgAdmin variables and keeps existing secrets when blank", () => {
    const template = deploymentTemplateById("pgadmin4");
    expect(template).toBeDefined();
    if (!template) return;
    const missing = resolveDeploymentTemplateInput(template, {
      env: { PGADMIN_DEFAULT_EMAIL: "ops@example.com" },
      secrets: {},
    });
    expect(missing.ok).toBe(false);
    const invalidEmail = resolveDeploymentTemplateInput(template, {
      env: { PGADMIN_DEFAULT_EMAIL: "not-an-email" },
      secrets: { PGADMIN_DEFAULT_PASSWORD: "supersecret" },
    });
    expect(invalidEmail.ok).toBe(false);
    const created = resolveDeploymentTemplateInput(template, {
      env: { PGADMIN_DEFAULT_EMAIL: "ops@example.com" },
      secrets: { PGADMIN_DEFAULT_PASSWORD: "supersecret" },
    });
    expect(created).toEqual({
      ok: true,
      env: [{ key: "PGADMIN_DEFAULT_EMAIL", value: "ops@example.com" }],
      newSecrets: [{ key: "PGADMIN_DEFAULT_PASSWORD", value: "supersecret" }],
      keptSecrets: [],
    });
    const kept = resolveDeploymentTemplateInput(
      template,
      { env: {}, secrets: {} },
      [
        {
          key: "PGADMIN_DEFAULT_PASSWORD",
          secretId: "00000000-0000-4000-8000-000000000001",
        },
      ],
    );
    expect(kept).toMatchObject({
      ok: true,
      keptSecrets: [
        {
          key: "PGADMIN_DEFAULT_PASSWORD",
          secretId: "00000000-0000-4000-8000-000000000001",
        },
      ],
    });
  });

  it("validates pgweb connection URLs, Gotify booleans and unknown keys", () => {
    const pgweb = deploymentTemplateById("pgweb");
    const gotify = deploymentTemplateById("gotify");
    expect(pgweb && gotify).toBeTruthy();
    if (!pgweb || !gotify) return;
    expect(
      resolveDeploymentTemplateInput(pgweb, {
        env: {},
        secrets: { PGWEB_DATABASE_URL: "mysql://wrong" },
      }).ok,
    ).toBe(false);
    expect(
      resolveDeploymentTemplateInput(pgweb, {
        env: { PGWEB_SESSIONS: "yes" },
        secrets: {
          PGWEB_DATABASE_URL:
            "postgres://app:secret@db:5432/app?sslmode=require",
        },
      }).ok,
    ).toBe(false);
    const resolved = resolveDeploymentTemplateInput(pgweb, {
      env: { PGWEB_SESSIONS: "1" },
      secrets: {
        PGWEB_DATABASE_URL: "postgres://app:secret@db:5432/app?sslmode=require",
      },
    });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.env).toEqual([{ key: "PGWEB_SESSIONS", value: "1" }]);
      expect(resolved.newSecrets[0]?.key).toBe("PGWEB_DATABASE_URL");
    }
    expect(
      resolveDeploymentTemplateInput(gotify, {
        env: { GOTIFY_REGISTRATION: "maybe" },
        secrets: { GOTIFY_DEFAULTUSER_PASS: "supersecret" },
      }).ok,
    ).toBe(false);
    expect(
      resolveDeploymentTemplateInput(gotify, {
        env: { GOTIFY_REGISTRATION: "true", UNKNOWN: "x" },
        secrets: { GOTIFY_DEFAULTUSER_PASS: "supersecret" },
      }).ok,
    ).toBe(false);
    expect(
      resolveDeploymentTemplateInput(gotify, {
        env: { GOTIFY_REGISTRATION: "true" },
        secrets: { GOTIFY_DEFAULTUSER_PASS: "line1\nline2" },
      }).ok,
    ).toBe(false);
  });

  it("materializes secret placeholders safely for compose", () => {
    const secretId = "3d8f7133-bd56-4689-bdf7-aa69a5a751b0";
    const artifact = `      PASSWORD: "__HA_SECRET_${secretId}__"\n`;
    const materialized = substituteServiceSecretPlaceholder(
      artifact,
      secretId,
      'pa$$"word\\n',
    );
    expect(materialized).toContain('PASSWORD: "pa$$$$\\"word\\\\n"');
    expect(materialized).not.toContain(secretId);
    expect(hasUnresolvedServiceSecret(materialized)).toBe(false);
    expect(hasUnresolvedServiceSecret(artifact)).toBe(true);
  });

  it("validates template plan requests and service specs", () => {
    const id = "1d8f7133-bd56-4689-bdf7-aa69a5a751b0";
    const request = deploymentTemplatePlanRequest.parse({
      resourceId: id,
      baseGeneration: 1,
      name: "pgadmin",
      serverId: id,
      publishPort: 5050,
      bindIp: "127.0.0.1",
      env: { PGADMIN_DEFAULT_EMAIL: "ops@example.com" },
      secrets: {},
    });
    expect(request.env.PGADMIN_DEFAULT_EMAIL).toBe("ops@example.com");
    expect(
      serviceDesired.safeParse({
        kind: "stateless",
        name: "web",
        serverId: id,
        image: "adminer:6.3.4",
        containerPort: 8080,
        publishPort: 8080,
        bindIp: "127.0.0.1",
        volume: null,
        env: [{ key: "DUP", value: "1" }],
        secrets: [{ key: "DUP", secretId: id }],
      }).success,
    ).toBe(false);
  });
});

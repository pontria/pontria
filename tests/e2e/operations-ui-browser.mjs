// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: local scenario launched with the settings fixtures
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_OPS_UI_ORIGIN;
const email = process.env.HA_OPS_UI_EMAIL;
const password = process.env.HA_OPS_UI_PASSWORD;
assert(
  origin && email && password,
  "Operations UI scenario requires HA_OPS_UI_ORIGIN/EMAIL/PASSWORD",
);

const evidence = new URL(
  "../../test-results/screenshots/operations-ui/",
  import.meta.url,
);
await mkdir(evidence, { recursive: true });
const shot = (name) => new URL(name, evidence).pathname;

async function audit(page, label) {
  const violations = (
    await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze()
  ).violations;
  assert.deepEqual(
    violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target }) => target),
    })),
    [],
    `${label} has accessibility violations`,
  );
  const overflow = await page.evaluate(() => ({
    document: document.documentElement.scrollWidth > innerWidth + 1,
    elements: [...document.querySelectorAll("*")]
      .filter(
        (element) =>
          element.getBoundingClientRect().right > innerWidth + 1 &&
          !element.closest('[data-slot="scroll-area-viewport"]') &&
          !element.closest('[data-slot="table-container"]') &&
          !element.closest('[class~="overflow-x-auto"]'),
      )
      .slice(0, 8)
      .map((element) => `${element.tagName}.${element.className}`),
  }));
  assert(
    !overflow.document && overflow.elements.length === 0,
    `${label} has horizontal overflow: ${overflow.elements.join(" | ")}`,
  );
}

const sampleReport = {
  serverId: "00000000-0000-4000-8000-000000000001",
  observedAt: "2026-12-27T10:00:00.000Z",
  readOnly: true,
  lifecycle: "unmanaged",
  network: {
    address: "10.20.0.11",
    cidr: "10.20.0.0/24",
    accessHealth: "ok",
  },
  observationHealth: {
    fresh: true,
    code: null,
    checkedAt: "2026-12-27T09:59:00.000Z",
  },
  resources: [
    {
      externalId: "legacy-postgres",
      kind: "postgresql",
      name: "legacy-postgres",
      image: "postgres:17",
      state: "running",
      ownership: "external",
      lifecycle: "unmanaged",
    },
    {
      externalId: "legacy-worker",
      kind: "container",
      name: "legacy-worker",
      image: "ghcr.io/example/worker:1.4",
      state: "exited",
      ownership: "external",
      lifecycle: "unmanaged",
    },
  ],
  volumes: [
    {
      externalId: "legacy-data",
      name: "legacy-data",
      ownership: "external",
      lifecycle: "unmanaged",
    },
  ],
  conflicts: [
    "The legacy-data volume is already referenced by the workspace; read-only, no changes allowed.",
  ],
  warnings: [
    "1 observed container is not running.",
    "Resources already match projects managed by this workspace: adoption is not offered.",
  ],
  applySupported: false,
};

const browser = await chromium.launch();
try {
  let session;
  for (const width of [1440, 768, 360]) {
    for (const colorScheme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width, height: 950 },
        colorScheme,
        storageState: session,
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      if (!session) {
        await page.goto(`${origin}/login`);
        await page.getByLabel("Email address").fill(email);
        await page.getByLabel("Password").fill(password);
        await page.getByRole("button", { name: "Sign in" }).click();
        await expect(
          page.getByRole("heading", { name: "Overview" }),
        ).toBeVisible();
        session = await context.storageState();
      }
      const capture = () => true;

      // Deployments
      await page.goto(`${origin}/app/deployments`);
      await expect(
        page.getByRole("heading", { name: "Deployments", level: 1 }),
      ).toBeVisible();
      await expect(page.getByRole("table").first()).toBeVisible();
      const search = page.getByRole("searchbox", {
        name: /deployments/i,
      });
      await search.fill("zzzz-deployment-not-found");
      await expect(page.getByText("No results", { exact: true })).toBeVisible();
      await search.fill("");
      await audit(page, `deployments list ${width} ${colorScheme}`);
      if (capture("deployments")) {
        await page.screenshot({
          path: shot(`deployments-list-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
      await page.getByRole("button", { name: "Deploy", exact: true }).click();
      const deployPopup = page.locator('[data-slot="popover-popup"]');
      await expect(deployPopup).toBeVisible();
      await expect(deployPopup).toHaveCSS("opacity", "1");
      await expect(
        page.getByRole("button", { name: /From a template/ }),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /Custom/ })).toBeVisible();
      await audit(page, `deploy menu ${width} ${colorScheme}`);
      await page.screenshot({
        path: shot(`deployments-deploy-menu-${width}-${colorScheme}.png`),
        fullPage: true,
      });
      await page.getByRole("button", { name: /From a template/ }).click();
      await expect(
        page.getByRole("heading", { name: "Tool catalog" }),
      ).toBeVisible();
      await expect(page.locator('img[src^="/template-icons/"]')).toHaveCount(6);
      await expect
        .poll(() =>
          page.evaluate(() =>
            [
              ...document.querySelectorAll('img[src^="/template-icons/"]'),
            ].every((image) => image.complete && image.naturalWidth > 0),
          ),
        )
        .toBe(true);
      for (const name of [
        "Uptime Kuma",
        "Adminer",
        "pgAdmin 4",
        "pgweb",
        "Gotify",
        "Databasus",
      ]) {
        await expect(
          page.getByRole("button", { name: `Deploy ${name}` }),
        ).toBeVisible();
      }
      await audit(page, `deployments templates ${width} ${colorScheme}`);
      if (capture("deployments")) {
        await page.screenshot({
          path: shot(`deployments-templates-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
      await page.getByRole("button", { name: "Deploy pgAdmin 4" }).click();
      await expect(
        page.getByRole("heading", { name: "Deploy pgAdmin 4" }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", {
          name: "Administrator email",
          exact: true,
        }),
      ).toHaveValue("admin@example.com");
      await expect(
        page.getByRole("textbox", {
          name: "Administrator password",
          exact: true,
        }),
      ).not.toHaveValue("");
      await audit(page, `deployment template form ${width} ${colorScheme}`);
      if (capture("deployments")) {
        await page.screenshot({
          path: shot(`deployments-template-form-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
      if (width === 1440 && colorScheme === "light") {
        await page.route(
          "**/api/v1/deployments/templates/pgadmin4/plan",
          (route) => {
            if (route.request().method() !== "POST") return route.continue();
            return route.fulfill({
              status: 201,
              json: {
                planId: "00000000-0000-4000-8000-000000000789",
                resourceId: "00000000-0000-4000-8000-000000000987",
                baseGeneration: 1,
                expiresAt: "2026-12-28T12:15:00.000Z",
                specHash: `sha256:${"c".repeat(64)}`,
                topologyDiff: { added: ["pgadmin4"], removedAfterDrain: [] },
                steps: [
                  {
                    id: "stage-config",
                    dependsOn: [],
                    actionKind: "stageConfig",
                    safetyClass: "reversible",
                  },
                  {
                    id: "validate-config",
                    dependsOn: ["stage-config"],
                    actionKind: "validateConfig",
                    safetyClass: "read",
                  },
                  {
                    id: "apply-service",
                    dependsOn: ["validate-config"],
                    actionKind: "applyService",
                    safetyClass: "reversible",
                  },
                  {
                    id: "verify-service",
                    dependsOn: ["apply-service"],
                    actionKind: "inspectService",
                    safetyClass: "read",
                  },
                ],
                risks: [
                  "Secrets are encrypted in Pontria, transferred over SSH, and written to the host Compose file (mode 0600).",
                  "Docker Compose downloads the image on the host if it is missing.",
                ],
                blockingChecks: [],
                requiredConfirmation: "approve",
              },
            });
          },
        );
        const templateForm = page.locator("form").filter({
          has: page.getByRole("button", { name: "Preview plan" }),
        });
        const serverSelect = templateForm.getByRole("combobox", {
          name: "Target server",
        });
        await serverSelect.focus();
        await page.keyboard.press("Enter");
        await expect(page.getByRole("listbox")).toBeVisible();
        await page.getByRole("option").first().click();
        await templateForm
          .getByRole("button", { name: "Preview plan" })
          .click();
        await expect(
          page.getByText("Plan review", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Apply plan" }),
        ).toBeVisible();
        await audit(page, "deployment template plan review");
        await page.screenshot({
          path: shot("deployments-template-plan-1440-light.png"),
          fullPage: true,
        });
        await page.getByRole("button", { name: "Close" }).click();
        await expect(
          page.getByText("Plan review", { exact: true }),
        ).toBeHidden();
        await page.unroute("**/api/v1/deployments/templates/pgadmin4/plan");
      }
      await page.getByRole("button", { name: "Cancel" }).first().click();
      await expect(
        page.getByRole("heading", { name: "Tool catalog" }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Close catalog" }).click();
      await page
        .getByRole("link", { name: /web-lab/ })
        .first()
        .click();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Deployment state" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Access the tool" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Declared configuration" }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Prerequisites" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Open the tool" }),
      ).toHaveAttribute("href", "http://127.0.0.1:18080/");
      await expect(
        page.getByText(/ssh -N -L 18080:127\.0\.0\.1:18080/),
      ).toBeVisible();
      await page.getByRole("button", { name: "Check prerequisites" }).click();
      await expect(page.getByRole("alert").first()).toBeVisible();
      await audit(page, `deployments detail ${width} ${colorScheme}`);
      if (capture("deployments")) {
        await page.screenshot({
          path: shot(`deployments-detail-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
      if (width === 1440 && colorScheme === "light") {
        const operationId = "00000000-0000-4000-8000-000000000123";
        const deploymentHref = new URL(page.url()).pathname;
        const deploymentId = deploymentHref.split("/").pop();
        await page.route(
          `**/api/v1/deployments/${deploymentId}`,
          async (route) => {
            if (route.request().method() !== "GET") return route.continue();
            const response = await route.fetch();
            const body = await response.json();
            body.desiredSpec.bindIp = "0.0.0.0";
            await route.fulfill({ json: body });
          },
        );
        await page.reload();
        await expect(
          page.getByText("Port exposed on all interfaces"),
        ).toBeVisible();
        await expect(
          page.getByRole("link", { name: "Open the tool" }),
        ).toHaveAttribute("href", "http://10.20.0.11:18080/");
        await expect(
          page.getByRole("heading", { name: "Access the tool" }),
        ).toBeVisible();
        await audit(page, "deployment direct access");
        await page.screenshot({
          path: shot("deployments-access-direct-1440-light.png"),
          fullPage: true,
        });
        await page.unroute(`**/api/v1/deployments/${deploymentId}`);
        await page.reload();
        await expect(page.getByText(/ssh -N -L 18080/)).toBeVisible();
        await page.route(
          `**/api/v1/operations?resourceKind=deployment&resourceId=${deploymentId}`,
          (route) =>
            route.fulfill({
              json: {
                items: [
                  {
                    id: operationId,
                    planId: operationId,
                    kind: "service.apply",
                    state: "failed",
                    resourceKind: "deployment",
                    resourceId: deploymentId,
                    errorCode: "E_PREFLIGHT_INVALID",
                    errorMessage: "Docker Compose is missing from the host.",
                    createdAt: "2026-12-27T09:00:00.000Z",
                    startedAt: "2026-12-27T09:00:01.000Z",
                    finishedAt: "2026-12-27T09:00:05.000Z",
                    steps: [
                      {
                        id: "stage-config",
                        state: "succeeded",
                        actionKind: "stageConfig",
                        attempt: 1,
                        dependsOn: [],
                      },
                      {
                        id: "apply-service",
                        state: "failed",
                        actionKind: "applyService",
                        attempt: 1,
                        dependsOn: ["stage-config"],
                        error: {
                          code: "E_PREFLIGHT_INVALID",
                          message: "Docker Compose is missing from the host.",
                        },
                      },
                    ],
                  },
                ],
                nextCursor: null,
              },
            }),
        );
        await page.route(`**/api/v1/operations/${operationId}`, (route) =>
          route.fulfill({
            json: {
              id: operationId,
              planId: operationId,
              kind: "service.apply",
              state: "failed",
              resourceKind: "deployment",
              resourceId: deploymentId,
              errorCode: "E_PREFLIGHT_INVALID",
              errorMessage: "Docker Compose is missing from the host.",
              createdAt: "2026-12-27T09:00:00.000Z",
              startedAt: "2026-12-27T09:00:01.000Z",
              finishedAt: "2026-12-27T09:00:05.000Z",
              steps: [
                {
                  id: "stage-config",
                  state: "succeeded",
                  actionKind: "stageConfig",
                  attempt: 1,
                  dependsOn: [],
                },
                {
                  id: "apply-service",
                  state: "failed",
                  actionKind: "applyService",
                  attempt: 1,
                  dependsOn: ["stage-config"],
                  error: {
                    code: "E_PREFLIGHT_INVALID",
                    message: "Docker Compose is missing from the host.",
                  },
                },
              ],
            },
          }),
        );
        await page.reload();
        await expect(
          page.getByRole("button", { name: "Latest operation" }),
        ).toBeVisible({ timeout: 8000 });
        await page.getByRole("button", { name: "Latest operation" }).click();
        await expect(page.getByLabel("Operation timeline")).toBeVisible();
        await expect(
          page.getByText("Deploy service", { exact: true }),
        ).toBeVisible();
        await expect(page.getByText(/Redacted events/)).toBeVisible();
        await expect(page.getByText(/E_PREFLIGHT_INVALID/)).toHaveCount(0);
        await audit(page, "deployment operation panel");
        await page.screenshot({
          path: shot("deployments-operation-1440-light.png"),
          fullPage: true,
        });
        await page.unrouteAll({ behavior: "ignoreErrors" });
        const editForm = page
          .locator("form")
          .filter({
            has: page.getByRole("button", { name: "Preview plan" }),
          })
          .first();
        await page.getByRole("button", { name: "Edit deployment" }).click();
        await expect(editForm).toBeVisible();
        await page.route("**/api/v1/plans", (route) => {
          if (route.request().method() !== "POST") return route.continue();
          return route.fulfill({
            status: 201,
            json: {
              planId: "00000000-0000-4000-8000-000000000456",
              resourceId: deploymentId,
              baseGeneration: 1,
              expiresAt: "2026-12-27T12:15:00.000Z",
              specHash: `sha256:${"a".repeat(64)}`,
              topologyDiff: { added: ["web-lab"], removedAfterDrain: [] },
              steps: [
                {
                  id: "stage-config",
                  dependsOn: [],
                  actionKind: "stageConfig",
                  safetyClass: "reversible",
                },
                {
                  id: "apply-service",
                  dependsOn: ["stage-config"],
                  actionKind: "applyService",
                  safetyClass: "reversible",
                },
                {
                  id: "verify-service",
                  dependsOn: ["apply-service"],
                  actionKind: "inspectService",
                  safetyClass: "read",
                },
              ],
              risks: ["The published port is exposed on the chosen address."],
              blockingChecks: ["E_PREFLIGHT_INVALID"],
              blockingDetails: [
                {
                  code: "E_PREFLIGHT_INVALID",
                  message:
                    "Docker Engine and Compose must be available on the host.",
                },
              ],
              requiredConfirmation: "approve",
            },
          });
        });
        await editForm.getByRole("button", { name: "Preview plan" }).click();
        await expect(
          page.getByText("Plan review", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByText("Apply blocked", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Apply plan" }),
        ).toBeDisabled();
        await page.getByRole("button", { name: "Close" }).click();
        await expect(
          page.getByText("Plan review", { exact: true }),
        ).toBeHidden();
        await expect(editForm).toBeVisible();
        await editForm.getByRole("button", { name: "Cancel" }).click();
        await page.unroute("**/api/v1/plans");

        const purgeDeploymentId = "00000000-0000-4000-8000-000000000777";
        const purgeVolumeId = "00000000-0000-4000-8000-000000000778";
        const purgeServerId = "00000000-0000-4000-8000-000000000779";
        const purgeVolumeName = `ha-${purgeDeploymentId.replaceAll("-", "").slice(0, 12)}-data`;
        const instant = "2026-12-28T10:00:00.000Z";
        let purgeRequested = false;
        let purgeDone = false;
        let purgeBody = null;
        let deleteCalled = false;
        const purgeView = (status) => ({
          id: "00000000-0000-4000-8000-000000000780",
          deploymentId: purgeDeploymentId,
          status,
          reason: "purge requested from the deployment page",
          volumes: [
            {
              serverId: purgeServerId,
              serverName: "pg-eu-1",
              name: purgeVolumeName,
              lifecycle: status === "succeeded" ? "deleted" : "retain",
            },
          ],
          requestedBy: "00000000-0000-4000-8000-000000000781",
          result: null,
          error: null,
          startedAt: null,
          finishedAt: null,
          createdAt: instant,
          updatedAt: instant,
        });
        await page.route(
          `**/api/v1/operations?resourceKind=deployment&resourceId=${purgeDeploymentId}`,
          (route) => route.fulfill({ json: { items: [] } }),
        );
        await page.route(
          `**/api/v1/deployments/${purgeDeploymentId}`,
          (route) => {
            if (route.request().method() === "DELETE") {
              deleteCalled = true;
              return route.fulfill({ status: 204 });
            }
            if (route.request().method() !== "GET") return route.continue();
            return route.fulfill({
              json: {
                id: purgeDeploymentId,
                name: "pgadmin4-retire",
                kind: "stateless",
                serverId: purgeServerId,
                serverName: "pg-eu-1",
                generation: 3,
                observedGeneration: 3,
                status: "deleted",
                health: "unknown",
                desiredSpec: {
                  kind: "stateless",
                  name: "pgadmin4-retire",
                  serverId: purgeServerId,
                  image:
                    "dpage/pgadmin4:9.20.0@sha256:be5b963a2c81bef2aef121e88d0258842b9594f096d83eb95ab6b11f071e1077",
                  containerPort: 80,
                  publishPort: 5050,
                  bindIp: "127.0.0.1",
                  volume: { name: "data", mountPath: "/var/lib/pgadmin" },
                  env: [],
                  secrets: [],
                  pullPolicy: "missing",
                  template: { id: "pgadmin4", version: 1 },
                },
                desiredSpecHash: `sha256:${"a".repeat(64)}`,
                configRevision: 3,
                observed: null,
                instances: [],
                volumes: [
                  {
                    id: purgeVolumeId,
                    serverId: purgeServerId,
                    serverName: "pg-eu-1",
                    name: purgeVolumeName,
                    mountPath: "/var/lib/pgadmin",
                    dataPath: `/var/lib/docker/volumes/${purgeVolumeName}/_data`,
                    lifecycle: purgeDone ? "deleted" : "retain",
                  },
                ],
                createdAt: instant,
                updatedAt: instant,
              },
            });
          },
        );
        await page.route(
          `**/api/v1/deployments/${purgeDeploymentId}/volume-purges`,
          (route) => {
            if (route.request().method() === "POST") {
              purgeBody = route.request().postDataJSON();
              purgeRequested = true;
              return route.fulfill({ status: 201, json: purgeView("queued") });
            }
            return route.fulfill({
              json: {
                items: purgeDone
                  ? [purgeView("succeeded")]
                  : purgeRequested
                    ? [purgeView("queued")]
                    : [],
              },
            });
          },
        );
        await page.goto(`${origin}/app/deployments/${purgeDeploymentId}`);
        await expect(
          page.getByRole("heading", { name: "Retained volumes" }),
        ).toBeVisible();
        await expect(page.getByText(purgeVolumeName)).toBeVisible();
        await expect(page.getByText("Irreversible purge")).toBeVisible();
        const purgeButton = page.getByRole("button", {
          name: "Purge volumes",
        });
        await expect(purgeButton).toBeDisabled();
        await page
          .getByLabel("Volume purge confirmation")
          .fill("pgadmin4-retire");
        await expect(purgeButton).toBeEnabled();
        await purgeButton.click();
        await expect
          .poll(() => purgeBody)
          .toEqual({
            confirmation: "pgadmin4-retire",
            reason: "purge requested from the deployment page",
          });
        await expect(page.getByText("Latest purge")).toBeVisible();
        await expect(page.getByText("Purge queued")).toBeVisible();
        await audit(page, "deployment volume purge");
        await page.screenshot({
          path: shot("deployments-volume-purge-1440-light.png"),
          fullPage: true,
        });
        purgeDone = true;
        await page.reload();
        await expect(
          page.getByText(/All volumes of this deployment have been deleted/),
        ).toBeVisible();
        await expect(
          page.getByText("Volumes purged", { exact: true }),
        ).toBeVisible();
        const removeButton = page.getByRole("button", {
          name: "Delete from list",
        });
        await expect(removeButton).toBeVisible();
        await audit(page, "deployment purge completed");
        await page.screenshot({
          path: shot("deployments-remove-from-list-1440-light.png"),
          fullPage: true,
        });
        await removeButton.click();
        await expect.poll(() => deleteCalled).toBe(true);
        await expect(page).toHaveURL(`${origin}/app/deployments`);
        await expect(
          page.getByRole("heading", { name: "Deployments", level: 1 }),
        ).toBeVisible();
        await page.unrouteAll({ behavior: "ignoreErrors" });
      }

      // Backups
      await page.goto(`${origin}/app/backups`);
      await expect(
        page.getByRole("heading", { name: "Backups", level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Backup plans" }),
      ).toBeVisible();
      const backupSearch = page.getByRole("searchbox", {
        name: /backups/i,
      });
      await backupSearch.fill("zzzz-backup-not-found");
      await expect(page.getByText("No results", { exact: true })).toBeVisible();
      await backupSearch.fill("");
      await audit(page, `backups list ${width} ${colorScheme}`);
      if (capture("backups")) {
        await page.screenshot({
          path: shot(`backups-list-${width}-${colorScheme}.png`),
          fullPage: false,
        });
      }
      const policyLink = page
        .getByRole("region", { name: "Backup plans" })
        .getByRole("link")
        .first();
      await expect(policyLink).toBeVisible();
      await policyLink.click();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Backup policy" }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Back up now" }),
      ).toBeVisible();
      await audit(page, `backup policy detail ${width} ${colorScheme}`);
      if (capture("backup-detail")) {
        await page.screenshot({
          path: shot(`backup-policy-detail-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
      if (width === 1440 && colorScheme === "light") {
        await page.getByRole("button", { name: "Edit plan" }).click();
        await expect(
          page.getByText("Edit backup plan", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("textbox", { name: "Name", exact: true }),
        ).not.toHaveValue("");
        await page.getByRole("button", { name: "Cancel" }).click();
      }
      await page.goto(`${origin}/app/backups`);
      const runLink = page
        .getByRole("region", { name: "Backup history" })
        .getByRole("link")
        .first();
      await expect(runLink).toBeVisible();
      await runLink.click();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Backup", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Isolated restore" }),
      ).toBeVisible();
      if (
        width === 1440 &&
        colorScheme === "light" &&
        (await page.getByRole("button", { name: "Restore plan" }).isVisible())
      ) {
        await page.getByRole("button", { name: "Restore plan" }).click();
        await expect(page.getByText(/Isolated plan · target/)).toBeVisible();
      }
      await audit(page, `backup run detail ${width} ${colorScheme}`);
      if (
        (width === 1440 && colorScheme === "light") ||
        (width === 360 && colorScheme === "dark")
      ) {
        await page.screenshot({
          path: shot(`backup-run-detail-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
      const restoreRow = page
        .getByRole("region", { name: "Restores" })
        .getByRole("link")
        .first();
      await page.goto(`${origin}/app/backups`);
      if ((await restoreRow.count()) > 0) {
        await restoreRow.click();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Isolated restore" }),
        ).toBeVisible();
        await audit(page, `restore detail ${width} ${colorScheme}`);
        if (
          (width === 1440 && colorScheme === "light") ||
          (width === 360 && colorScheme === "dark")
        ) {
          await page.screenshot({
            path: shot(`restore-detail-${width}-${colorScheme}.png`),
            fullPage: true,
          });
        }
      }
      if (width === 1440 && colorScheme === "light") {
        await page.goto(`${origin}/app/backups`);
        await page.getByRole("button", { name: "Add backup plan" }).click();
        await expect(
          page.getByText("New backup plan", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("textbox", { name: "Name", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("spinbutton", {
            name: "Full retention",
            exact: true,
          }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Close", exact: true }).click();
        await expect(
          page.getByText("New backup plan", { exact: true }),
        ).toBeHidden();
      }

      // Monitoring
      await page.goto(`${origin}/app/monitoring`);
      await expect(
        page.getByRole("heading", { name: "Monitoring", level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Alerts", exact: true }),
      ).toBeVisible();
      const alertSearch = page.getByRole("searchbox", {
        name: /alerts/i,
      });
      await alertSearch.fill("zzzz-alert-not-found");
      await expect(page.getByText("No results", { exact: true })).toBeVisible();
      await alertSearch.fill("");
      await audit(page, `monitoring alerts ${width} ${colorScheme}`);
      if (capture("monitoring")) {
        await page.screenshot({
          path: shot(`monitoring-alerts-${width}-${colorScheme}.png`),
          fullPage: false,
        });
      }
      await page.getByRole("link", { name: "Metrics", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Metrics", exact: true }),
      ).toBeVisible();
      const metricSearch = page.getByRole("searchbox", {
        name: /metrics/i,
      });
      await metricSearch.fill("zzzz-metric-not-found");
      await expect(page.getByText("No results", { exact: true })).toBeVisible();
      await metricSearch.fill("");
      await audit(page, `monitoring metrics ${width} ${colorScheme}`);
      if (capture("monitoring")) {
        await page.screenshot({
          path: shot(`monitoring-metrics-${width}-${colorScheme}.png`),
          fullPage: false,
        });
      }

      // Import lecture seule
      await page.goto(`${origin}/app/imports`);
      await expect(
        page.getByRole("heading", { name: "Import", level: 1 }),
      ).toBeVisible();
      const serverSelect = page.getByRole("combobox", {
        name: "Server",
        exact: true,
      });
      await expect(serverSelect).toBeVisible();
      await page.route("**/api/v1/servers/*/imports/observe", async (route) => {
        const request = route.request();
        if (request.method() !== "POST") return route.continue();
        const url = new URL(request.url());
        const serverId = url.pathname.split("/").at(-3) ?? "";
        await route.fulfill({
          json: { ...sampleReport, serverId },
        });
      });
      await page.getByRole("button", { name: "Scan read-only" }).click();
      await expect(
        page.getByText("Scan results", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("legacy-postgres", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(/adoption automatique non disponible/),
      ).toBeVisible();
      await expect(page.getByText(/1 observed container/)).toBeVisible();
      await expect(page.getByText(/Reported conflicts/)).toBeVisible();
      await audit(page, `imports ${width} ${colorScheme}`);
      if (capture("imports")) {
        await page.screenshot({
          path: shot(`imports-${width}-${colorScheme}.png`),
          fullPage: true,
        });
      }
      await page.unroute("**/api/v1/servers/*/imports/observe");

      assert.deepEqual(
        pageErrors,
        [],
        `page errors at ${width} ${colorScheme}`,
      );
      await context.close();
      console.log(
        `Operations UI ${width}px ${colorScheme}: lists, details, filters, forms and axe PASS`,
      );
    }
  }
} finally {
  await browser.close();
}

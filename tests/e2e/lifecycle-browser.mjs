import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const {
  HA_LIFECYCLE_TEST_ORIGIN: origin,
  HA_LIFECYCLE_TEST_EMAIL: email,
  HA_LIFECYCLE_TEST_PASSWORD: password,
} = process.env;
assert(
  origin && email && password,
  "lifecycle requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/lifecycle/",
  import.meta.url,
);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch();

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
    document: document.documentElement.scrollWidth > innerWidth,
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

      await page.goto(`${origin}/app/imports`);
      await expect(
        page.getByRole("heading", { name: "Import", level: 1 }),
      ).toBeVisible();
      const serverSelect = page.getByRole("combobox", {
        name: "Server",
        exact: true,
      });
      await expect(serverSelect).toBeVisible();
      await serverSelect.click();
      await page.getByRole("option", { name: /node-one/ }).click();
      await expect(serverSelect).toContainText("node-one");
      await page.getByRole("button", { name: "Scan read-only" }).click();
      await expect(page.getByText("Scan results")).toBeVisible();
      await expect(
        page.getByText("lifecycle-ui-legacy", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(/adoption automatique non disponible/),
      ).toBeVisible();
      await audit(page, `imports ${width} ${colorScheme}`);
      await page.screenshot({
        path: new URL(`imports-${width}-${colorScheme}.png`, evidence).pathname,
        fullPage: true,
      });

      await page.goto(`${origin}/app/monitoring/maintenance`);
      await expect(
        page.getByRole("heading", { name: "Monitoring", level: 1 }),
      ).toBeVisible();
      await page
        .getByRole("combobox", { name: "Cluster", exact: true })
        .click();
      await page.getByRole("option", { name: "pg-lab · pg" }).click();
      await expect(
        page.getByText("Retire cluster", { exact: true }).first(),
      ).toBeVisible();
      const confirmation = page.getByLabel("Cluster retirement confirmation");
      await confirmation.fill("pg-lab");
      await expect(
        page.getByRole("button", { name: "Retire cluster" }),
      ).toBeEnabled();
      await expect(page.getByText(/retains all volumes/)).toBeVisible();
      await expect(
        page.getByText("Replace a quorum member", { exact: true }).first(),
      ).toBeVisible();
      await page.getByLabel("Voting member to replace").click();
      await page.getByRole("option").first().click();
      await page.getByLabel("Replacement server").click();
      await page.getByRole("option", { name: "node-two", exact: true }).click();
      await page
        .getByLabel("Quorum member replacement confirmation")
        .fill("pg-lab");
      await expect(
        page.getByRole("button", { name: "Replace member" }),
      ).toBeEnabled();
      await expect(
        page.getByText("Purge retained volumes", { exact: true }).first(),
      ).toBeVisible();
      await expect(
        page.getByText(/The cluster must first be retired/),
      ).toBeVisible();
      await audit(page, `monitoring retire ${width} ${colorScheme}`);
      await page.screenshot({
        path: new URL(`monitoring-retire-${width}-${colorScheme}.png`, evidence)
          .pathname,
        fullPage: true,
      });
      console.log(`lifecycle browser ${width}px ${colorScheme} PASS`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const {
  HA_OPS_TEST_ORIGIN: origin,
  HA_OPS_TEST_EMAIL: email,
  HA_OPS_TEST_PASSWORD: password,
} = process.env;
assert(
  origin && email && password,
  "operations requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/operations/",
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

      await page.goto(`${origin}/app/backups`);
      await expect(
        page.getByRole("heading", { name: "Backups", level: 1 }),
      ).toBeVisible();
      await expect(page.getByText("pg-full", { exact: true })).toBeVisible();
      await expect(page.getByText("redis-rdb", { exact: true })).toBeVisible();
      await expect(page.getByText("cp-sqlite", { exact: true })).toBeVisible();
      await expect(page.getByText("Verified").first()).toBeVisible();
      await page.getByRole("link", { name: /pg-full/ }).click();
      await expect(
        page.getByText("PostgreSQL full + WAL pgBackRest").first(),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Back up now" }).first(),
      ).toBeVisible();
      await audit(page, `backups ${width} ${colorScheme}`);
      await page.screenshot({
        path: new URL(`backups-${width}-${colorScheme}.png`, evidence).pathname,
        fullPage: true,
      });

      if (width === 1440 && colorScheme === "light") {
        await page.goto(`${origin}/app/backups`);
        await page.getByRole("button", { name: "Add backup plan" }).click();
        await expect(page.getByText("New backup plan")).toBeVisible();
        await expect(
          page.getByRole("textbox", { name: "Name", exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("spinbutton", { name: "Full retention", exact: true }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Close", exact: true }).click();
        await page
          .getByRole("region", { name: "Backup history" })
          .getByRole("link", { name: /pg-lab/ })
          .first()
          .click();
        await page
          .getByRole("button", { name: "Restore plan" })
          .first()
          .click();
        await expect(page.getByText(/Isolated plan · target/)).toBeVisible();
      }

      await page.goto(`${origin}/app/monitoring`);
      await expect(
        page.getByRole("heading", { name: "Monitoring", level: 1 }),
      ).toBeVisible();
      await expect(
        page.getByText(/restore_failed|backup_stale/).first(),
      ).toBeVisible();
      await page.getByRole("link", { name: "Metrics" }).click();
      await expect(
        page.getByRole("heading", { name: "Metrics" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Databases and access", exact: true }),
      ).toBeHidden();
      await expect(
        page.getByRole("link", { name: "Maintenance", exact: true }),
      ).toBeHidden();
      await audit(page, `monitoring ${width} ${colorScheme}`);
      await page.screenshot({
        path: new URL(`monitoring-${width}-${colorScheme}.png`, evidence)
          .pathname,
        fullPage: true,
      });

      await page.goto(`${origin}/app/clusters`);
      await page
        .getByRole("link", { name: /pg-lab/ })
        .first()
        .click();
      await expect(page).toHaveURL(/\/app\/clusters\/[0-9a-f-]+$/);
      const pgClusterPath = new URL(page.url()).pathname;
      await page
        .getByRole("link", { name: "Databases and access", exact: true })
        .click();
      await expect(page).toHaveURL(`${origin}${pgClusterPath}/databases`);
      await page.getByRole("button", { name: "New database" }).click();
      await expect(
        page.getByText("Create a PostgreSQL database", { exact: true }),
      ).toBeVisible();
      await expect(page.getByLabel("Database name")).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Owner", exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Close form" }).click();
      await page
        .getByRole("tab", { name: "Roles and secrets", exact: true })
        .click();
      await expect(
        page.getByText("app_orders_reader", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "Stage rotation" }).first(),
      ).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Cluster", exact: true }),
      ).toBeHidden();
      await audit(page, `cluster databases ${width} ${colorScheme}`);
      await page.screenshot({
        path: new URL(`cluster-databases-${width}-${colorScheme}.png`, evidence)
          .pathname,
        fullPage: true,
      });

      if (width === 1440 && colorScheme === "light") {
        await page.goto(`${origin}/app/redis`);
        await page
          .getByRole("link", { name: /redis-ops/ })
          .first()
          .click();
        await expect(page).toHaveURL(/\/app\/redis\/[0-9a-f-]+$/);
        const redisClusterPath = new URL(page.url()).pathname;
        await page
          .getByRole("link", { name: "Redis access", exact: true })
          .click();
        await expect(page).toHaveURL(`${origin}${redisClusterPath}/databases`);
        await page.getByRole("button", { name: "New ACL user" }).click();
        await expect(
          page.getByText("Create a typed Redis ACL", { exact: true }),
        ).toBeVisible();
        await expect(page.getByLabel("Key pattern")).toBeVisible();
        await expect(
          page.getByText("app_reader", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Rotate secret" }).first(),
        ).toBeVisible();
        await page.goto(`${origin}${pgClusterPath}/databases`);
        await page.getByRole("button", { name: "New database" }).click();
        await expect(
          page.getByRole("button", { name: "Create database" }),
        ).toBeEnabled();
      }

      console.log(`operations browser ${width}px ${colorScheme} PASS`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_POSTGRES_TEST_ORIGIN;
const email = process.env.HA_POSTGRES_TEST_EMAIL;
const password = process.env.HA_POSTGRES_TEST_PASSWORD;
assert(
  origin && email && password,
  "PostgreSQL HA requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/postgres-ha/",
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
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    `${label} has horizontal overflow`,
  );
}

try {
  let session;
  for (const [width, colorScheme] of [
    [1440, "light"],
    [1440, "dark"],
    [768, "light"],
    [768, "dark"],
    [360, "dark"],
    [360, "light"],
  ]) {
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
    await page.goto(`${origin}/app/clusters`);
    await expect(
      page.getByRole("heading", { name: "PostgreSQL HA" }),
    ).toBeVisible();
    await expect(page.getByText("pg-lab", { exact: true })).toBeVisible();
    await expect(page.getByText("pg-async", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /pg-lab/ }).click();
    await expect(page.getByText(/Quorum OK/).first()).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Switchover", exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Restart/ }).first(),
    ).toBeVisible();
    await audit(page, `clusters ${width} ${colorScheme}`);
    await page.screenshot({
      path: new URL(`clusters-${width}-${colorScheme}.png`, evidence).pathname,
      fullPage: true,
    });
    console.log(
      `PostgreSQL HA Coss PostgreSQL ${width}px ${colorScheme}: topology, axe and responsive PASS`,
    );

    if (width === 1440 && colorScheme === "light") {
      await page.goto(`${origin}/app/clusters`);
      await page
        .getByRole("button", { name: "New PostgreSQL cluster" })
        .click();
      const form = page.locator("form").filter({
        has: page.getByRole("button", { name: "Preview plan" }),
      });
      await form.getByLabel("Cluster name").fill("pg-ui-preview");
      for (const index of [0, 1, 2]) {
        await form.locator(`input[name="pgPort${index}"]`).fill("5442");
        await form.locator(`input[name="patroniPort${index}"]`).fill("8018");
        await form.locator(`input[name="clientPort${index}"]`).fill("2399");
        await form.locator(`input[name="peerPort${index}"]`).fill("2390");
      }
      await audit(page, "cluster wizard");
      await form.getByRole("button", { name: "Preview plan" }).click();
      await expect(
        page.getByText("PostgreSQL plan review", { exact: true }),
      ).toBeVisible();
      const apply = page.getByRole("button", { name: "Apply plan" });
      await expect(apply).toBeDisabled();
      await page.getByLabel(/I confirm applying this plan/).check();
      await expect(apply).toBeEnabled();
      await page.screenshot({
        path: new URL("plan-review-1440-light.png", evidence).pathname,
        fullPage: true,
      });
      await page.getByRole("button", { name: "Back" }).click();
      await expect(
        page.getByText("PostgreSQL plan review", { exact: true }),
      ).toBeHidden();
      await page.getByRole("link", { name: /pg-lab/ }).click();
      await page
        .getByRole("button", { name: "Switchover", exact: true })
        .first()
        .click();
      await expect(
        page.getByText("PostgreSQL plan review", { exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Back" }).click();
      console.log(
        "PostgreSQL HA wizard, plan review, confirmation gate and action preview PASS",
      );
    }
    await context.close();
  }
} finally {
  await browser.close();
}

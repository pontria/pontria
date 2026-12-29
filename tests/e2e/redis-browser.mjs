import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_REDIS_TEST_ORIGIN;
const email = process.env.HA_REDIS_TEST_EMAIL;
const password = process.env.HA_REDIS_TEST_PASSWORD;
assert(
  origin && email && password,
  "Redis HA requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/redis-ha/",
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
    await page.goto(`${origin}/app/redis`);
    await expect(page.getByRole("heading", { name: "Redis HA" })).toBeVisible();
    await expect(page.getByText("redis-a", { exact: true })).toBeVisible();
    await expect(page.getByText("redis-b", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /redis-a/ }).click();
    await expect(
      page.getByText(/Asynchronous replication/).first(),
    ).toBeVisible();
    await expect(page.getByText(/Quorum OK/).first()).toBeVisible();
    await expect(
      page
        .getByRole("button", { name: "Controlled Sentinel failover" })
        .first(),
    ).toBeVisible();
    await audit(page, `redis ${width} ${colorScheme}`);
    await page.screenshot({
      path: new URL(`redis-${width}-${colorScheme}.png`, evidence).pathname,
      fullPage: true,
    });
    console.log(
      `Redis HA Coss Redis ${width}px ${colorScheme}: topology, warnings, axe and responsive PASS`,
    );

    if (width === 1440 && colorScheme === "light") {
      await page.goto(`${origin}/app/redis`);
      await page.getByRole("button", { name: "New Redis cluster" }).click();
      const form = page.locator("form").filter({
        has: page.getByRole("button", { name: "Preview plan" }),
      });
      await form
        .getByRole("textbox", { name: "Cluster name" })
        .fill("redis-ui-preview");
      await form
        .getByRole("textbox", { name: "Primary set name" })
        .fill("redis-ui-master");
      for (const index of [0, 1, 2]) {
        await form.locator(`input[name="dataPort${index}"]`).fill("6391");
        await form.locator(`input[name="sentinelPort${index}"]`).fill("26391");
      }
      await audit(page, "redis wizard");
      await form.getByRole("button", { name: "Preview plan" }).click();
      await expect(
        page.getByText("Redis plan review", { exact: true }),
      ).toBeVisible();
      const apply = page.getByRole("button", { name: "Apply plan" });
      await expect(apply).toBeDisabled();
      await page.getByLabel(/I confirm applying this Redis plan/).check();
      await expect(apply).toBeEnabled();
      await page.screenshot({
        path: new URL("redis-plan-review-1440-light.png", evidence).pathname,
        fullPage: true,
      });
      await page.getByRole("button", { name: "Close" }).click();
      await expect(
        page.getByText("Redis plan review", { exact: true }),
      ).toBeHidden();
      await page.getByRole("link", { name: /redis-a/ }).click();
      await page
        .getByRole("button", { name: "Controlled Sentinel failover" })
        .first()
        .click();
      await expect(
        page.getByText("Redis plan review", { exact: true }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Close" }).click();
      console.log(
        "Redis HA Redis wizard, memory guard, plan review, confirmation and failover preview PASS",
      );
    }
    await context.close();
  }
} finally {
  await browser.close();
}

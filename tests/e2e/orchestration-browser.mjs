import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_DEPLOY_TEST_ORIGIN;
const email = process.env.HA_DEPLOY_TEST_EMAIL;
const password = process.env.HA_DEPLOY_TEST_PASSWORD;
assert(
  origin && email && password,
  "orchestration requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/orchestration/",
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
      viewport: { width, height: 900 },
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

    await page.goto(`${origin}/app/deployments`);
    await expect(
      page.getByRole("heading", { name: "Deployments" }),
    ).toBeVisible();
    const deployment = page.getByRole("link", {
      name: "web-lab Docker host",
      exact: true,
    });
    await expect(deployment).toBeVisible();
    await expect(
      page.getByText("Ready", { exact: true }).first(),
    ).toBeVisible();
    await audit(page, `deployments ${width} ${colorScheme}`);
    await deployment.click();
    if (width === 1440 && colorScheme === "light") {
      await page
        .getByRole("button", { name: "Latest operation" })
        .first()
        .click();
      await expect(page.getByLabel("Operation timeline")).toBeVisible();
      await expect(page.getByText(/Redacted events/)).toBeVisible();
    }
    await page.screenshot({
      path: new URL(`deployments-${width}-${colorScheme}.png`, evidence)
        .pathname,
      fullPage: true,
    });

    await page.goto(`${origin}/app/networks`);
    await expect(page.getByRole("heading", { name: "Networks" })).toBeVisible();
    await expect(
      page.getByText("lab-private-renamed", { exact: true }),
    ).toBeVisible();
    await audit(page, `networks ${width} ${colorScheme}`);
    if (width === 1440 && colorScheme === "light") {
      await page.getByRole("link", { name: /lab-private-renamed/ }).click();
      await page.getByRole("button", { name: "Diagnose" }).first().click();
      await expect(
        page.getByText("Pairwise latency", { exact: true }),
      ).toBeVisible();
    }
    await page.screenshot({
      path: new URL(`networks-${width}-${colorScheme}.png`, evidence).pathname,
      fullPage: true,
    });
    console.log(
      `orchestration Coss deployments/networks ${width}px ${colorScheme}: axe and responsive PASS`,
    );

    if (width === 1440 && colorScheme === "light") {
      await page.goto(`${origin}/app/deployments`);
      await page.getByRole("button", { name: "Deploy", exact: true }).click();
      await page.getByRole("button", { name: /Custom/ }).click();
      const form = page.locator("form").filter({
        has: page.getByRole("button", { name: "Preview plan" }),
      });
      await form
        .getByRole("textbox", { name: "Deployment name" })
        .fill("ui-preview");
      const server = form.getByRole("combobox", { name: "Target server" });
      await server.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.getByRole("option", { name: "Docker host" }).click();
      await form.getByRole("button", { name: "Preview plan" }).click();
      await expect(
        page.getByText("Plan review", { exact: true }),
      ).toBeVisible();
      const apply = page.getByRole("button", { name: "Apply plan" });
      await expect(apply).toBeDisabled();
      await page
        .getByRole("checkbox", {
          name: /I confirm applying this plan/,
        })
        .check();
      await expect(apply).toBeEnabled();
      await page.getByRole("button", { name: "Close" }).click();
      await expect(page.getByText("Plan review", { exact: true })).toBeHidden();
      console.log(
        "orchestration plan preview, confirmation gate and dismissal PASS",
      );
    }
    await context.close();
  }
} finally {
  await browser.close();
}

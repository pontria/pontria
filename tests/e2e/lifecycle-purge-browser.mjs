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
      await page.goto(`${origin}/app/monitoring/maintenance`);
      await expect(
        page.getByRole("heading", { name: "Monitoring", level: 1 }),
      ).toBeVisible();
      await page
        .getByRole("combobox", { name: "Cluster", exact: true })
        .click();
      await page.getByRole("option", { name: "pg-lab · pg" }).click();
      await expect(
        page.getByText("Purge retained volumes", { exact: true }).first(),
      ).toBeVisible();
      await expect(page.getByText(/Irreversible action/)).toBeVisible();
      await expect(
        page.getByText(/administrator re-authentication/),
      ).toBeVisible();
      await page
        .getByLabel("Password for purge request")
        .fill("fixture-password");
      await page.getByLabel("Volume purge confirmation").fill("pg-lab");
      await expect(
        page.getByRole("button", { name: "Purge volumes" }),
      ).toBeEnabled();
      await audit(page, `monitoring purge ${width} ${colorScheme}`);
      await page.screenshot({
        path: new URL(`monitoring-purge-${width}-${colorScheme}.png`, evidence)
          .pathname,
        fullPage: true,
      });
      console.log(`lifecycle purge browser ${width}px ${colorScheme} PASS`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

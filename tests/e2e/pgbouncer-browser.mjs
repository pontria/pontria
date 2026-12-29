import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const {
  HA_PGBOUNCER_TEST_ORIGIN: origin,
  HA_PGBOUNCER_TEST_EMAIL: email,
  HA_PGBOUNCER_TEST_PASSWORD: password,
} = process.env;
assert(
  origin && email && password,
  "PgBouncer requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/pgbouncer/",
  import.meta.url,
);
await mkdir(evidence, { recursive: true });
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
      await page.goto(`${origin}/app/access`);
      await expect(
        page.getByRole("heading", { name: "Access points" }),
      ).toBeVisible();
      await page.getByRole("link", { name: /pg-app-pool/ }).click();
      const pool = page.locator('[aria-label="pg-app-pool"]');
      await expect(pool.getByText("node-one:6432")).toBeVisible();
      await expect(pool.getByText("HAProxy · pg-app-write")).toBeVisible();
      await expect(pool.getByText(/Connection budget/)).toBeVisible();
      await pool.getByText("Connection guide").click();
      await expect(pool.getByText(/Prisma 7\.10\.1/)).toBeVisible();
      await expect(pool.getByText(/DIRECT_URL/).first()).toBeVisible();
      await page.goto(`${origin}/app/access`);
      await page.getByRole("link", { name: /pg-pool-external/ }).click();
      const external = page.locator('[aria-label="pg-pool-external"]');
      await expect(
        external.getByText("External · node-proxy:25432"),
      ).toBeVisible();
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
      );
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.screenshot({
        path: new URL(`access-pool-${width}-${colorScheme}.png`, evidence)
          .pathname,
        fullPage: true,
      });

      if (width === 1440 && colorScheme === "light") {
        await page.goto(`${origin}/app/access`);
        await page.getByRole("button", { name: "Add access point" }).click();
        const chooser = page.getByRole("combobox", { name: "Target" });
        await chooser.focus();
        await chooser.press("Enter");
        await page.getByRole("option", { name: "PgBouncer pool" }).click();
        await expect(page.getByLabel("Pool mode")).toBeVisible();
        await page.getByText("Pool limits and timeouts").click();
        await expect(
          page.getByRole("spinbutton", { name: /^Pool par base/ }),
        ).toBeVisible();
        const placement = page.getByRole("checkbox", { name: /node-proxy/ });
        await placement.focus();
        await placement.press("Space");
        await expect(placement).toBeChecked();
        await page.screenshot({
          path: new URL("access-pool-form-1440-light.png", evidence).pathname,
          fullPage: true,
        });
        await page.getByRole("button", { name: "Close", exact: true }).click();

        await page
          .getByRole("button", { name: "Pair a proxy and a pool" })
          .click();
        await expect(
          page.getByRole("textbox", { name: /^Chain prefix/ }),
        ).toBeVisible();
        await expect(
          page.getByText("PgBouncer servers", { exact: true }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Close", exact: true }).click();
      }
      console.log(`PgBouncer browser ${width}px ${colorScheme} PASS`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

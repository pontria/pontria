import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const {
  HA_ACCESS_TEST_ORIGIN: origin,
  HA_ACCESS_TEST_EMAIL: email,
  HA_ACCESS_TEST_PASSWORD: password,
} = process.env;
assert(
  origin && email && password,
  "access requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/access-points/",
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
      await page.getByRole("link", { name: /pg-write/ }).click();
      const writer = page.locator('[aria-label="pg-write"]');
      await expect(writer.getByText("node-proxy:15432")).toBeVisible();
      await writer.getByText("Connection guide").click();
      await expect(
        writer
          .getByText(/Lets you read and write on the PostgreSQL primary/)
          .first(),
      ).toBeVisible();
      await expect(
        writer.getByRole("heading", { name: "When to use each target" }),
      ).toBeVisible();
      await expect(writer.getByText(/sslnegotiation=direct/)).toBeVisible();
      await expect(page).toHaveTitle("Pontria");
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
        path: new URL(`access-${width}-${colorScheme}.png`, evidence).pathname,
        fullPage: true,
      });

      if (width === 1440 && colorScheme === "light") {
        await page.goto(`${origin}/app/access`);
        await page.getByRole("button", { name: "Add access point" }).click();
        const hint = page.getByRole("button", { name: "Help: Target" });
        await page.getByRole("combobox", { name: "Cluster" }).press("Tab");
        await expect(hint).toBeFocused();
        const targetHint = page.locator('[data-slot="tooltip-popup"]').filter({
          hasText: "Which target should I choose?",
        });
        await expect(targetHint).toContainText(
          "reads and writes on the primary",
        );
        await expect(targetHint).toContainText(
          "The application must explicitly use this address",
        );
        await hint.press("Escape");
        const chooser = page.getByRole("combobox", { name: "Target" });
        await expect(chooser).toHaveAccessibleDescription(
          /read(?:s)? and writ/,
        );
        await chooser.focus();
        await chooser.press("Enter");
        await expect(
          page.getByRole("option", { name: "PostgreSQL · Read" }),
        ).toBeVisible();
        await page.getByRole("option", { name: "PostgreSQL · Read" }).click();
        await expect(chooser).toHaveAccessibleDescription(/replicas/);
        await expect(
          page.getByRole("spinbutton", { name: /^PostgreSQL port/ }),
        ).toHaveValue("15433");
        await expect(
          page.getByRole("spinbutton", { name: /^Maximum lag/ }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Close", exact: true }).click();
        await page.getByRole("link", { name: /pg-write/ }).click();
        await writer.getByRole("button", { name: "Edit placement" }).click();
        const node = page.getByRole("checkbox", { name: /node-one/ });
        await node.focus();
        await node.press("Space");
        await expect(node).toBeChecked();
        await page.getByRole("button", { name: "Prepare plan" }).click();
        await expect(
          page.getByText("Plan review", { exact: true }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Apply plan" }),
        ).toBeDisabled();
        await expect(
          page.getByRole("heading", { name: "Planned sequence" }),
        ).toBeVisible();
        await expect(
          page.getByRole("button", { name: "Copy plan fingerprint" }),
        ).toBeVisible();
        await expect(
          page.getByText(/configureAccessReplica|drainAccessReplica/),
        ).toHaveCount(0);
        await expect(
          page
            .locator("section")
            .filter({
              has: page.getByRole("heading", { name: "Planned sequence" }),
            })
            .getByText("node-one", { exact: true })
            .first(),
        ).toBeVisible();
        await page.screenshot({
          path: new URL("access-plan-review.png", evidence).pathname,
          fullPage: true,
        });
        await page.getByRole("button", { name: "Back", exact: true }).click();
        await expect(node).toBeChecked();
      }
      console.log(`access browser ${width}px ${colorScheme} PASS`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

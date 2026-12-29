import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_SSH_TEST_ORIGIN;
const email = process.env.HA_SSH_TEST_EMAIL;
const password = process.env.HA_SSH_TEST_PASSWORD;
const [legacyAddress, legacyCidr] = process.argv.slice(2);
assert(
  origin && email && password,
  "SSH inventory requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/ssh-inventory/",
  import.meta.url,
);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch();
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
      viewport: { width, height: 850 },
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
    await page.goto(`${origin}/app/servers`);
    await expect(page.getByRole("heading", { name: "Servers" })).toBeVisible();
    await expect(
      page.getByText("Isolated host", { exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: /Isolated host/ }).click();
    await expect(
      page.getByText("Transfer verified", { exact: true }).first(),
    ).toBeVisible();
    await page.goto(`${origin}/app/servers`);
    await page.getByRole("button", { name: "Add server", exact: true }).click();
    const route = page.getByRole("combobox", { name: "SSH path" });
    await route.focus();
    await page.keyboard.press("Enter");
    const options = page.getByRole("listbox");
    await expect(options).toBeVisible();
    await expect(
      page.getByRole("option", { name: "Via bastion" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(options).toBeHidden();
    await expect(route).toBeFocused();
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
      "Inventory has horizontal overflow",
    );
    if (
      width === 1440 &&
      colorScheme === "light" &&
      legacyAddress &&
      legacyCidr
    ) {
      await page.getByRole("link", { name: /Inventory server/ }).click();
      await page
        .getByRole("button", { name: "Configure SSH connection" })
        .click();
      const form = page.locator("form").filter({
        has: page.getByRole("button", { name: "Save connection" }),
      });
      await expect(
        form.getByRole("textbox", { name: "Server name" }),
      ).toHaveValue("Inventory server");
      await form
        .getByRole("textbox", { name: "SSH address" })
        .fill(legacyAddress);
      await form.getByRole("spinbutton", { name: "SSH port" }).fill("22442");
      await form
        .getByRole("textbox", { name: "Dedicated SSH account" })
        .fill("labssh");
      await form.getByText("Advanced options (high availability)").click();
      await form
        .getByRole("textbox", { name: "Failure domain (optional)" })
        .fill("zone-ssh");
      await form.getByRole("button", { name: "Save connection" }).click();
      await expect(form).toBeHidden();
      await expect(
        page.getByText("Inventory server", { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(`${legacyAddress}:22442 · zone-ssh`, { exact: true }),
      ).toBeVisible();
      console.log("SSH inventory migrated server SSH form PASS");
    }
    await page.screenshot({
      path: new URL(`inventory-${width}-${colorScheme}.png`, evidence).pathname,
      fullPage: true,
    });
    console.log(
      `SSH inventory Coss inventory ${width}px ${colorScheme}: select keyboard and axe PASS`,
    );
    await context.close();
  }
} finally {
  await browser.close();
}

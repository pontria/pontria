// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: scenario launched with target server settings
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_SERVER_TEST_ORIGIN;
const email = process.env.HA_SERVER_TEST_EMAIL;
const password = process.env.HA_SERVER_TEST_PASSWORD;
assert(origin && email && password, "Server actions require credentials");

const evidence = new URL(
  "../../test-results/screenshots/servers-actions/",
  import.meta.url,
);
await mkdir(evidence, { recursive: true });
const shot = (name) => new URL(name, evidence).pathname;

async function checkAxe(page, label) {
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
    `${label} has axe violations`,
  );
}

const tempName = `tmp-ui-${Date.now()}`;
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(`${origin}/login`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto(`${origin}/app/servers`);
  await page.getByRole("button", { name: "Add server", exact: true }).click();
  await expect(
    page.getByRole("textbox", { name: "SSH address", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Allowed network (CIDR)")).toHaveCount(0);
  await expect(
    page.getByRole("textbox", {
      name: "Failure domain (optional)",
      exact: true,
    }),
  ).toBeHidden();
  await page
    .getByRole("textbox", { name: "SSH address", exact: true })
    .fill("10.20.0.11");
  await expect(page.getByText("Server already present")).toBeVisible();
  await expect(page.getByText(/pg-eu-1 already uses/)).toBeVisible();
  await page
    .getByRole("textbox", { name: "SSH address", exact: true })
    .fill("198.51.100.25");
  await expect(page.getByText("Server already present")).toBeHidden();
  await page
    .getByRole("textbox", { name: "Server name", exact: true })
    .fill(tempName);
  await page
    .getByRole("textbox", { name: "Dedicated SSH account", exact: true })
    .fill("ha-admin");
  await checkAxe(page, "server form");
  await page.screenshot({
    path: shot("server-form-1440-light.png"),
    animations: "disabled",
  });
  await page.getByRole("button", { name: "Create server" }).click();
  await expect(page).toHaveURL(/\/app\/servers\/[0-9a-f-]+$/);
  await expect(
    page.getByRole("heading", { name: tempName, level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Copy panel public key" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Verify and connect" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Delete server" }).click();
  await expect(
    page.getByRole("button", { name: "Confirm deletion" }),
  ).toBeVisible();
  await checkAxe(page, "server delete confirmation");
  await page.screenshot({
    path: shot("server-delete-confirm-1440-light.png"),
    animations: "disabled",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Confirm deletion" }).click();
  await expect(page).toHaveURL(`${origin}/app/servers`);
  await expect(
    page.getByRole("link", { name: new RegExp(tempName) }),
  ).toHaveCount(0);

  await page.getByRole("link", { name: /pg-eu-1/ }).click();
  await expect(
    page.getByRole("button", { name: "Copy panel public key" }),
  ).toBeVisible();
  const copyButton = page.getByRole("button", {
    name: "Copy panel public key",
  });
  await copyButton.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("Copied.", { exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  const shown = await copyButton
    .locator("xpath=preceding-sibling::code")
    .textContent();
  assert(copied.startsWith("ssh-ed25519 "), copied);
  assert.equal(copied, shown?.trim());
  await checkAxe(page, "server detail copy");
  await page.screenshot({
    path: shot("server-detail-copy-1440-light.png"),
    animations: "disabled",
    fullPage: true,
  });
  assert.deepEqual(pageErrors, []);
  console.log("Server form, copy and delete browser scenario PASS");
  await context.close();
} finally {
  await browser.close();
}

// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: settings scenario launched directly with lab settings
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_UI_TEST_ORIGIN;
const email = process.env.HA_UI_TEST_EMAIL;
const password = process.env.HA_UI_TEST_PASSWORD;
assert(
  origin && email && password,
  "UI browser scenario must provide ephemeral credentials",
);

const evidence = new URL("../../test-results/screenshots/UX/", import.meta.url);
await mkdir(evidence, { recursive: true });
const shot = (name) => new URL(name, evidence).pathname;
const overviewEvidence = new URL(
  "../../test-results/screenshots/overview/",
  import.meta.url,
);
await mkdir(overviewEvidence, { recursive: true });
const overviewShot = (name) => new URL(name, overviewEvidence).pathname;
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function checkNoOverflow(page, label) {
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
    `${label} content scrolls horizontally`,
  );
}

async function checkAxe(page, label) {
  const violations = (
    await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze()
  ).violations;
  assert.deepEqual(
    violations.map(({ id, nodes }) => ({
      id,
      targets: nodes.map(({ target, html, failureSummary }) => ({
        target,
        html,
        failureSummary,
      })),
    })),
    [],
    `${label} has axe violations`,
  );
}

const browser = await chromium.launch();
try {
  let storageState;
  const first = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: "light",
  });
  const loginPage = await first.newPage();
  await loginPage.goto(`${origin}/login`);
  await loginPage.getByRole("heading", { name: "Pontria" }).waitFor();
  await loginPage.screenshot({ path: shot("login-1440-light.png") });
  await loginPage.keyboard.press("Tab");
  await expect(loginPage.getByLabel("Email address")).toBeFocused();
  await loginPage.keyboard.type(email);
  await loginPage.keyboard.press("Tab");
  await expect(loginPage.getByLabel("Password")).toBeFocused();
  await loginPage.keyboard.type(password);
  await loginPage.keyboard.press("Enter");
  await loginPage.getByRole("heading", { name: "Overview" }).waitFor();
  await loginPage.getByRole("link", { name: "Settings" }).click();
  await loginPage.getByRole("heading", { name: "Settings" }).waitFor();
  const workspaceName = await loginPage
    .getByRole("textbox", { name: "Workspace name" })
    .inputValue();
  assert(workspaceName.length > 0, "Settings form did not load");
  storageState = await first.storageState();
  await first.close();

  for (const width of [360, 768, 1440]) {
    for (const colorScheme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width, height: 850 },
        colorScheme,
        reducedMotion: "reduce",
        storageState,
      });
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));
      await page.goto(`${origin}/app`);
      await page.getByRole("heading", { name: "Overview" }).waitFor();
      await page.screenshot({
        path: overviewShot(`overview-${width}-${colorScheme}.png`),
        animations: "disabled",
        fullPage: false,
      });
      const overviewMain = page.getByRole("main");
      for (const [label, href] of [
        ["Servers", "/app/servers"],
        ["PostgreSQL HA", "/app/clusters"],
        ["Redis HA", "/app/redis"],
        ["Access points", "/app/access"],
        ["Open alerts", "/app/monitoring"],
      ]) {
        await expect(
          overviewMain.getByRole("link", {
            name: new RegExp(`^${escapeRegExp(label)}\\s+\\d`),
          }),
        ).toHaveAttribute("href", href);
      }
      assert(
        !(await overviewMain.innerText()).includes("#deleted-"),
        `overview ${width} ${colorScheme} exposes deleted clusters`,
      );
      await expect(
        page.getByText(/^Updated at \d{2}:\d{2}:\d{2} UTC$/),
      ).toBeVisible();
      const refresh = page.getByRole("button", {
        name: "Refresh",
        exact: true,
      });
      await refresh.focus();
      await expect(refresh).toBeFocused();
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: "Overview" }).waitFor();
      await checkNoOverflow(page, `overview ${width} ${colorScheme}`);
      await checkAxe(page, `overview ${width} ${colorScheme}`);

      if (width < 768) {
        const trigger = page.getByRole("button", {
          name: "Menu",
          exact: true,
        });
        await trigger.focus();
        await page.keyboard.press("Enter");
        const drawer = page.getByRole("dialog", { name: "Navigation" });
        await drawer.waitFor();
        await expect
          .poll(async () => (await drawer.boundingBox())?.x ?? -1000)
          .toBeGreaterThan(-2);
        if (width === 360 && colorScheme === "dark") {
          await page.screenshot({
            path: shot("navigation-360-dark.png"),
            animations: "disabled",
          });
        }
        await page.keyboard.press("Escape");
        await drawer.waitFor({ state: "hidden" });
        assert(
          await trigger.evaluate((button) => button === document.activeElement),
          "Navigation focus did not return to the trigger",
        );
        await page.keyboard.press("Enter");
      }

      await page.getByRole("link", { name: "Settings" }).click();
      if (width < 768) {
        await page
          .getByRole("dialog", { name: "Navigation" })
          .waitFor({ state: "hidden" });
        await page.waitForTimeout(300);
      }
      await page.getByRole("heading", { name: "Settings" }).waitFor();
      await checkNoOverflow(page, `settings ${width} ${colorScheme}`);
      await checkAxe(page, `settings ${width} ${colorScheme}`);
      if (
        (width === 1440 && colorScheme === "light") ||
        (width === 360 && colorScheme === "dark")
      ) {
        await page.screenshot({
          path: shot(`settings-${width}-${colorScheme}.png`),
          animations: "disabled",
        });
      }

      if (width < 768) {
        await page.getByRole("button", { name: "Menu", exact: true }).click();
      }
      await page.getByRole("link", { name: "Servers" }).click();
      if (width < 768) {
        await page
          .getByRole("dialog", { name: "Navigation" })
          .waitFor({ state: "hidden" });
        await page.waitForTimeout(300);
      }
      await page.getByRole("heading", { name: "Servers" }).waitFor();
      await checkNoOverflow(page, `servers ${width} ${colorScheme}`);
      await checkAxe(page, `servers ${width} ${colorScheme}`);
      if (
        (width === 1440 && colorScheme === "light") ||
        (width === 360 && colorScheme === "dark")
      ) {
        await page.screenshot({
          path: shot(`servers-${width}-${colorScheme}.png`),
          animations: "disabled",
        });
      }

      for (const [label, key] of [
        ["PostgreSQL HA", "clusters"],
        ["Redis HA", "redis"],
        ["Monitoring", "monitoring"],
      ]) {
        if (width < 768) {
          await page.getByRole("button", { name: "Menu", exact: true }).click();
        }
        await page.getByRole("link", { name: label }).click();
        if (width < 768) {
          await page
            .getByRole("dialog", { name: "Navigation" })
            .waitFor({ state: "hidden" });
        }
        await page.getByRole("heading", { name: label, level: 1 }).waitFor();
        await checkNoOverflow(page, `${key} ${width} ${colorScheme}`);
        await checkAxe(page, `${key} ${width} ${colorScheme}`);
        if (
          (width === 1440 &&
            (colorScheme === "light" || colorScheme === "dark")) ||
          (width === 360 && colorScheme === "dark")
        ) {
          await page.screenshot({
            path: shot(`${key}-${width}-${colorScheme}.png`),
            animations: "disabled",
            fullPage: false,
          });
        }
      }

      for (const [key, section] of [
        ["servers", "Connection and diagnostics"],
        ["clusters", "PostgreSQL members"],
        ["redis", "Redis nodes"],
        ["networks", "Network configuration"],
        ["deployments", "Deployment state"],
        ["access", null],
        ["exposures", null],
        ["backups", null],
      ]) {
        await page.goto(`${origin}/app/${key}`);
        const links = page.getByRole("main").locator(`a[href^="/app/${key}/"]`);
        const first = links.first();
        await expect(first).toBeVisible();
        await checkAxe(page, `${key} list ${width} ${colorScheme}`);
        if (section) {
          await expect(page.getByText(section, { exact: true })).toBeHidden();
        }
        const href = await first.getAttribute("href");
        const search = page.getByRole("searchbox").first();
        await search.fill("zzzz-ressource-inexistante");
        await expect(
          page.getByText("No results", { exact: true }),
        ).toBeVisible();
        await search.fill("");
        await first.focus();
        await page.keyboard.press("Enter");
        await expect(page).toHaveURL(`${origin}${href}`);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(
          page.getByRole("heading", { name: "Resource unavailable" }),
        ).toBeHidden();
        if (key === "clusters" || key === "redis") {
          await expect(page.getByText(section, { exact: true })).toBeVisible();
        }
        await checkNoOverflow(page, `${key} detail ${width} ${colorScheme}`);
        await checkAxe(page, `${key} detail ${width} ${colorScheme}`);
        if (key === "clusters" || key === "servers") {
          await page.screenshot({
            path: shot(`${key}-detail-${width}-${colorScheme}.png`),
            animations: "disabled",
          });
        }
        if (key === "clusters") {
          await page
            .getByRole("link", { name: "Databases and access", exact: true })
            .click();
          await expect(page).toHaveURL(`${origin}${href}/databases`);
          await expect(
            page.getByRole("link", {
              name: "Databases and access",
              exact: true,
            }),
          ).toHaveAttribute("aria-current", "page");
          await expect(
            page.getByRole("combobox", { name: "Cluster", exact: true }),
          ).toBeHidden();
          await page.goto(`${origin}${href}`);
        }
        await page.reload();
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await page.getByRole("link", { name: /^Back · / }).click();
        await expect(page).toHaveURL(`${origin}/app/${key}`);
      }
      await page.goto(`${origin}/app/clusters/not-found`);
      await expect(
        page.getByRole("heading", { name: "Resource unavailable" }),
      ).toBeVisible();
      await page.goto(`${origin}/app/monitoring`);
      await expect(page.getByRole("heading", { name: "Alerts" })).toBeVisible();
      await expect(
        page.getByRole("combobox", { name: "Cluster", exact: true }),
      ).toBeHidden();
      await page.getByRole("link", { name: "Metrics", exact: true }).click();
      await expect(
        page.getByRole("heading", { name: "Metrics" }),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Databases and access", exact: true }),
      ).toBeHidden();
      await expect(
        page.getByRole("link", { name: "Maintenance", exact: true }),
      ).toBeHidden();
      await expect(
        page.getByRole("combobox", { name: "Cluster", exact: true }),
      ).toBeHidden();

      if (width === 1440 && colorScheme === "light") {
        await page.route("**/*_rsc*", async (route) => {
          await new Promise((resolve) => setTimeout(resolve, 1200));
          await route.continue();
        });
        await page.getByRole("link", { name: "Overview" }).click();
        try {
          await page
            .getByRole("status", { name: "Loading workspace" })
            .waitFor({ timeout: 900 });
          await page.screenshot({
            path: overviewShot("loading-1440-light.png"),
            animations: "disabled",
          });
        } catch {
          console.log("Loading skeleton screenshot skipped (not observed)");
        }
        await page.getByRole("heading", { name: "Overview" }).waitFor();
        await page.unroute("**/*_rsc*");
      }

      if (width === 1440 && colorScheme === "dark") {
        const toggle = page.getByRole("button", {
          name: "Toggle navigation",
        });
        await toggle.click();
        await page.waitForTimeout(250);
        await page.getByRole("link", { name: "Servers" }).hover();
        await page
          .getByRole("tooltip")
          .waitFor({ timeout: 3000 })
          .catch(() => {});
        await page.waitForTimeout(200);
        await page.screenshot({
          path: shot("sidebar-collapsed-1440-dark.png"),
          animations: "disabled",
        });
        await toggle.click();
      }

      assert.deepEqual(
        pageErrors,
        [],
        `page errors at ${width} ${colorScheme}`,
      );
      await context.close();
      console.log(
        `UI ${width}px ${colorScheme}: lists, detail pages, search, keyboard, deep links, monitoring, and axe PASS`,
      );
    }
  }
} finally {
  await browser.close();
}

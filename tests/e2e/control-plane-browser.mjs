import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const origin = process.env.HA_AUTH_TEST_ORIGIN;
const email = process.env.HA_AUTH_TEST_EMAIL;
const password = process.env.HA_AUTH_TEST_PASSWORD;
assert(
  origin && email && password,
  "Docker browser scenario must provide ephemeral credentials",
);

const evidence = new URL(
  "../../test-results/screenshots/control-plane/",
  import.meta.url,
);
await mkdir(evidence, { recursive: true });
const browser = await chromium.launch();

try {
  let storageState;
  for (const width of [360, 768, 1440]) {
    for (const colorScheme of ["light", "dark"]) {
      const context = await browser.newContext({
        viewport: { width, height: 850 },
        colorScheme,
        storageState,
      });
      const page = await context.newPage();
      await page.goto(`${origin}/login`);
      await page.getByRole("heading", { name: "Pontria" }).waitFor();
      if (
        (width === 1440 && colorScheme === "light") ||
        (width === 360 && colorScheme === "dark")
      ) {
        await page.screenshot({
          path: new URL(`login-${width}-${colorScheme}.png`, evidence).pathname,
        });
      }
      if (!storageState) {
        await page.keyboard.press("Tab");
        await expect(page.getByLabel("Email address")).toBeFocused();
        await page.keyboard.type(email);
        await page.keyboard.press("Tab");
        await expect(page.getByLabel("Password")).toBeFocused();
        await page.keyboard.type(password);
        const [login] = await Promise.all([
          page.waitForResponse((response) =>
            response.url().endsWith("/api/v1/auth/sign-in/email"),
          ),
          page.keyboard.press("Enter"),
        ]);
        assert.equal(login.status(), 200, "Keyboard sign-in failed");
        await page.getByRole("heading", { name: "Overview" }).waitFor();
        storageState = await context.storageState();
        console.log("Chromium: keyboard sign-in PASS");
      } else {
        await page.goto(`${origin}/app`);
      }
      await page.getByRole("heading", { name: "Overview" }).waitFor();
      if (width < 768) {
        const drawerTrigger = page.getByRole("button", {
          name: "Menu",
          exact: true,
        });
        await drawerTrigger.focus();
        await page.keyboard.press("Enter");
        const drawer = page.getByRole("dialog", { name: "Navigation" });
        await drawer.waitFor();
        await expect
          .poll(async () => (await drawer.boundingBox())?.x ?? -1000)
          .toBeGreaterThan(-2);
        if (colorScheme === "dark") {
          await page.screenshot({
            path: new URL("drawer-360-dark.png", evidence).pathname,
            animations: "disabled",
          });
        }
        await page.keyboard.press("Escape");
        await page
          .getByRole("dialog", { name: "Navigation" })
          .waitFor({ state: "hidden" });
        assert(
          await drawerTrigger.evaluate(
            (button) => button === document.activeElement,
          ),
          "Drawer focus did not return to the trigger",
        );
        await page.keyboard.press("Enter");
      }
      await page.getByRole("link", { name: "Settings", exact: true }).click();
      const settings = page.getByRole("textbox", { name: /Workspace name/ });
      await settings.waitFor();
      assert.equal(await settings.inputValue(), "Persistent settings");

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
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
        "Settings content scrolls horizontally",
      );
      await page.screenshot({
        path: new URL(`settings-${width}-${colorScheme}.png`, evidence)
          .pathname,
      });
      console.log(
        `Chromium ${width}px ${colorScheme}: navigation, persistent settings and axe PASS`,
      );
      await context.close();
    }
  }
} finally {
  await browser.close();
}

import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { chromium, expect } from "@playwright/test";

const {
  HA_EXPOSURE_TEST_ORIGIN: origin,
  HA_EXPOSURE_TEST_EMAIL: email,
  HA_EXPOSURE_TEST_PASSWORD: password,
} = process.env;
assert(
  origin && email && password,
  "exposures requires the running Docker fixture",
);

const evidence = new URL(
  "../../test-results/screenshots/exposures/",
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
      await page.goto(`${origin}/app/exposures`);
      await expect(
        page.getByRole("heading", { name: "Exposures" }),
      ).toBeVisible();
      await page
        .getByRole("link", { name: /pg-write.*Existing TCP load balancer/ })
        .click();
      const tcpCard = page
        .locator('[aria-label^="exposure-"]')
        .filter({ hasText: "Existing TCP load balancer" });
      await expect(tcpCard).toBeVisible();
      await expect(tcpCard.getByText(/node-proxy:25432/)).toBeVisible();
      await expect(
        tcpCard.getByText("Proxies to register in the load balancer", {
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        tcpCard.getByText(/Load balancer health check/),
      ).toBeVisible();
      await page.goto(`${origin}/app/exposures`);
      await page.getByRole("link", { name: /pg-write.*Cloudflare LB/ }).click();
      const dnsCard = page
        .locator('[aria-label^="exposure-"]')
        .filter({ hasText: "Cloudflare LB" });
      await expect(dnsCard).toBeVisible();
      await expect(dnsCard.getByText(/Cloudflare LB/)).toBeVisible();
      await page.goto(`${origin}/app/exposures`);
      await page.getByRole("link", { name: /pg-write.*Floating IP/ }).click();
      const vipCard = page
        .locator('[aria-label^="exposure-"]')
        .filter({ hasText: "Floating IP" });
      await expect(vipCard).toBeVisible();
      await expect(vipCard.getByText(/L2\/ARP/)).toBeVisible();
      await expect(page).toHaveTitle("Pontria");
      const exposureViolations = (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze()
      ).violations;
      assert.deepEqual(
        exposureViolations.map(({ id, nodes }) => ({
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
        path: new URL(`exposures-${width}-${colorScheme}.png`, evidence)
          .pathname,
        fullPage: true,
      });

      if (width === 1440 && colorScheme === "light") {
        await page.goto(`${origin}/app/exposures`);
        await page.getByRole("button", { name: "Declare access" }).click();
        await expect(
          page.getByRole("textbox", {
            name: "Address used by applications",
          }),
        ).toBeVisible();
        await expect(
          page.getByText("Path and proxies to configure"),
        ).toBeVisible();
        await expect(
          page.getByRole("textbox", { name: "Proxy health path" }),
        ).toBeVisible();
        await page.getByRole("button", { name: "Close", exact: true }).click();
      }
      console.log(`exposures browser ${width}px ${colorScheme} PASS`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}

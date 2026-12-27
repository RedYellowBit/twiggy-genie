import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const base = process.argv[2] || "http://127.0.0.1:3000";
mkdirSync("tmp", { recursive: true });
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
});
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 390 ? 844 : 900 },
    });
    const p = await context.newPage();
    p.on("pageerror", (e) =>
      console.log("browser error", e.message.slice(0, 100)),
    );
    p.on("response", (r) => {
      if (r.status() >= 400)
        console.log("HTTP", r.status(), new URL(r.url()).pathname);
    });
    const click = async (name: string) =>
      p
        .getByRole("button", { name, exact: true })
        .first()
        .click({ timeout: 15000 });
    await p.goto(base);
    await p
      .getByText("Ask Genie", { exact: true })
      .last()
      .waitFor({ state: "attached", timeout: 15000 });
    await p.screenshot({ path: "tmp/start" + width + ".png" });
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (width === 390) await click("Explore");
    await click("Add");
    await click("Preview order");
    await p.getByRole("button", { name: /Confirm order/ }).click();
    await p
      .getByText(/PLACED ·/)
      .first()
      .waitFor();
    if (width === 1440) {
      await p
        .locator(".progress")
        .filter({ hasText: /accepted/i })
        .waitFor({ timeout: 25000 });
      console.log("Live order update received in chat");
    }
    await click("Cancel order");
    await p
      .getByText(/CANCELLED ·/)
      .first()
      .waitFor();
    await p.reload();
    if (width === 390) await click("Bag (0)");
    await p
      .getByText(/CANCELLED ·/)
      .first()
      .waitFor();
    console.log(base, width, "incognito order, cancel and reload passed");
    if (width === 1440) {
      // Seed a large test bag using the same API as the manual controls.
      await p.evaluate(async () => {
        const r = await fetch("/api/commerce/add_to_cart", {
          method: "POST",
          headers: {
            Authorization: "Bearer " + sessionStorage.token,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ dish_id: "D0001", quantity: 7 }),
        });
        if (!r.ok) throw Error("Cannot create test cart");
      });
      await p.reload();
      await click("Preview order");
      const first = p.getByRole("button", { name: /Confirm step 1/ });
      assert.ok(await first.isDisabled());
      await p.getByRole("checkbox").check();
      await first.click();
      await p.getByRole("button", { name: /Confirm again/ }).click();
      await p
        .locator(".order")
        .filter({ hasText: /PLACED.*2401/ })
        .first()
        .waitFor();
      await click("Cancel order");
      console.log("Budget approval and two-stage checkout passed");
    }
    await context.close();
  }
} finally {
  await browser.close();
}

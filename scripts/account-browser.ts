import { chromium } from "playwright-core";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "chrome",
  headless: true,
});
try {
  const page = await browser.newPage();
  const email = randomUUID() + "@example.org",
    password = randomUUID();
  const click = async (name: string) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const credentials = async () => {
    await page.locator("[name=email]").fill(email);
    await page.locator("[name=password]").fill(password);
  };
  await page.goto(process.argv[2] || "http://127.0.0.1:3000");
  await click("Sign in");
  await click("Create account");
  await credentials();
  await page.locator("[name=diet]").selectOption("jain");
  await page.locator("[name=city]").selectOption("Delhi");
  await page.locator("form .primary").click();
  await page.getByText("Jain · ₹500 budget").waitFor();
  await click("Add");
  await page.getByText("Preview order", { exact: true }).waitFor();
  await click("Account");
  await click("Sign out");
  await page.getByText("Room for something good").waitFor();
  await click("Sign in");
  await credentials();
  await page.locator("form .primary").click();
  await page.getByText("Preview order", { exact: true }).waitFor();
  assert.equal(await page.locator(".location").innerText(), "Delhi");
  await page.getByText("Jain · ₹500 budget").waitFor();
  console.log(
    "Incognito signup, profile, guest separation, login and persisted Jain bag passed",
  );
  // Only the browser event wiring is simulated. No audio is recorded.
  await page.addInitScript(() => {
    (window as any).SpeechRecognition = class {
      onresult!: (e: unknown) => void;
      onend!: () => void;
      start() {
        this.onresult({
          results: [[{ transcript: "A mild vegetarian lunch" }]],
        });
        this.onend();
      }
      abort() {}
    };
  });
  await page.reload();
  await click("Dictate request");
  assert.equal(
    await page.getByRole("textbox", { name: "Ask Genie" }).inputValue(),
    "A mild vegetarian lunch",
  );
  console.log("Synthetic speech recognition event populated editable text");
} finally {
  await browser.close();
}

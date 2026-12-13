import assert from "node:assert/strict";
import { after, before } from "node:test";
import { chromium, firefox, webkit } from "playwright";

const engines = { chromium, firefox, webkit };
const engine = engines[process.env.TEST_BROWSER || "chromium"];
const studioURL = process.env.STUDIO_URL || "http://127.0.0.1:4173/";
let browser;

before(async () => {
  assert(engine, "TEST_BROWSER must be chromium, firefox or webkit");
  browser = await engine.launch({
    executablePath: process.env.BROWSER_EXECUTABLE,
  });
});
after(async () => browser?.close());

export async function withStudio(run) {
  const context = await browser.newContext({ acceptDownloads: true });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(studioURL);
    if (process.env.STUDIO_RELEASE) {
      const version = await page
        .locator('script[type="module"][src^="./app.js"]')
        .evaluate((script) => new URL(script.src).searchParams.get("v"));
      assert.equal(
        version,
        process.env.STUDIO_RELEASE.slice(0, 8),
        "Browser loaded a different release",
      );
    }
    await page.locator(".frame-tile").first().waitFor();
    await run(page);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}

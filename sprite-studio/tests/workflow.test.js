import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("the studio opens with its layout, icons and a painted sprite preview", () =>
  withStudio(async (page) => {
    assert.equal(
      await page.locator(".top-inner").evaluate((bar) => getComputedStyle(bar).display),
      "flex",
    );
    assert(await page.locator("#auto-link svg").isVisible());
    assert(await page.locator("#project-file").isEnabled());
    assert(await page.locator("#preview-art").evaluate((canvas) => {
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
      return data.some((value, index) => index % 4 === 3 && value > 0);
    }));
  }));

test("True Pixel honors the selected backdrop on both previews in dark mode", () =>
  withStudio(async (page) => {
    await page.locator("#pixel-link").click();
    const root = page.locator("#true-pixel-page");
    const backdrop = root.locator("[data-background]");
    await backdrop.waitFor();
    const backgrounds = () => root.locator(".tp-stage").evaluateAll((stages) =>
      stages.map((stage) => {
        const style = getComputedStyle(stage);
        return [style.backgroundColor, style.backgroundImage];
      }),
    );
    const choices = await backdrop.locator("option").evaluateAll((rows) => rows.map((o) => o.value));
    const light = new Map();
    for (const choice of choices) {
      await backdrop.selectOption(choice);
      if (choice === "Custom") await root.locator("[data-custom-background]").fill("#ef9444");
      const [source, result] = await backgrounds();
      assert.deepEqual(result, source, choice);
      light.set(choice, source);
    }
    assert.deepEqual(light.get("White"), ["rgb(255, 255, 255)", "none"]);
    assert.deepEqual(light.get("Custom"), ["rgb(239, 148, 68)", "none"]);
    await page.locator("#theme-toggle").click();
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    for (const choice of choices) {
      await backdrop.selectOption(choice);
      const [source, result] = await backgrounds();
      assert.deepEqual(result, source, choice);
      if (choice === "Checker") {
        assert.match(source[1], /repeating-conic-gradient/);
        assert.notDeepEqual(source, light.get(choice));
      } else {
        assert.deepEqual(source, light.get(choice), choice);
      }
    }
  }));

test("a cropped sequence keeps its pixels through Analyzer, True Pixel and PNG export", () =>
  withStudio(async (page) => {
    const encoded = await page.evaluate(() =>
      ["#cc3434", "#399564", "#435eb1"].map((color) => {
        const canvas = document.createElement("canvas");
        canvas.width = 16;
        canvas.height = 12;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = color;
        ctx.fillRect(2, 2, 11, 7);
        return canvas.toDataURL().split(",")[1];
      }),
    );
    const files = encoded.map((base64, i) => ({
      name: "sprite-" + i + ".png",
      mimeType: "image/png",
      buffer: Buffer.from(base64, "base64"),
    }));
    const dialog = page.locator("dialog[open]").last();
    await page.locator("#import").click();
    await dialog.locator("input[type=file]").setInputFiles(files);
    await dialog
      .getByRole("button", { name: "Import frames", exact: true })
      .click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator(".frame-tile").count(), 3);
    await page.locator("#crop-frame").click();
    for (const [field, value] of Object.entries({
      x: 1,
      y: 1,
      width: 12,
      height: 9,
    })) {
      await dialog.locator('[name="' + field + '"]').fill(String(value));
    }
    await dialog.locator('[name="scope"]').selectOption("all");
    await dialog.getByRole("button", { name: "Apply crop" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator("#stage-size").innerText(), "12 × 9 px");

    await page.locator("#analyzer-link").click();
    const analyzer = page.locator("#analyzer-page");
    const start = analyzer.locator("[data-v=start]");
    await start.fill("2");
    await start.press("Tab");
    await analyzer.locator("[data-a=toPixel]").click();
    const tool = page.locator("#true-pixel-page");
    assert.equal(
      await tool.locator("[data-count]").textContent(),
      "2 / 2 frames",
    );
    await tool.locator("[data-setting=palette]").selectOption("GBA");
    await tool.locator("[data-setting=dither]").selectOption("ordered");
    await tool.locator("[data-do=export]").click();
    const pending = page.waitForEvent("download");
    await dialog.locator("[data-do=raw]").click();
    const bytes = await readFile(await (await pending).path());

    const matches = await tool
      .locator('[data-cell="output"] canvas')
      .evaluate(async (preview, png) => {
        const img = new Image();
        img.src = "data:image/png;base64," + png;
        await img.decode();
        const decoded = document.createElement("canvas");
        decoded.width = img.width;
        decoded.height = img.height;
        const ctx = decoded.getContext("2d");
        ctx.drawImage(img, 0, 0);
        const middle = ctx.getImageData(
          Math.floor(img.width / 2),
          Math.floor(img.height / 2),
          1,
          1,
        ).data;
        return (
          decoded.toDataURL() === preview.toDataURL() &&
          middle[1] > middle[0] &&
          middle[1] > middle[2] &&
          middle[3] === 255 &&
          ctx.getImageData(0, 0, 1, 1).data[3] === 0
        );
      }, bytes.toString("base64"));
    assert(
      matches,
      "Expected the selected green frame, transparent corner and exact preview pixels",
    );
    await page.goBack();
    await analyzer.waitFor();
    assert.equal(new URL(page.url()).hash, "#sprite-analyzer");
  }));

test("keyboard menus return focus and leaving a tool dismisses its dialog", () =>
  withStudio(async (page) => {
    const trigger = page.locator("#frame-more");
    await trigger.focus();
    await page.keyboard.press("Enter");
    const items = page.getByRole("menuitem");
    await page.keyboard.press("End");
    assert(await items.last().evaluate((e) => e === document.activeElement));
    await page.keyboard.press("ArrowDown");
    assert(await items.first().evaluate((e) => e === document.activeElement));
    await page.keyboard.press("Escape");
    assert(await trigger.evaluate((e) => e === document.activeElement));

    await page.locator("#analyzer-link").click();
    await page.locator("#analyzer-page .an-sheet-canvas").waitFor();
    await page.locator("#help").click();
    await page.goBack();
    await page.locator("#auto-page").waitFor();
    assert.equal(await page.locator("dialog[open]").count(), 0);
  }));

test("leaving a tool before it loads keeps the editor active", () =>
  withStudio(async (page) => {
    let release;
    const gate = new Promise((done) => {
      release = done;
    });
    const moduleURL = /\/true-pixel\.js(?:\?.*)?$/;
    await page.route(moduleURL, async (route) => {
      await gate;
      await route.continue();
    });
    const requested = page.waitForRequest(moduleURL);
    await page.locator("#pixel-link").click();
    const request = await requested;
    await page.locator("#auto-link").click();
    await page.locator("#auto-page").waitFor();
    const downloaded = page.waitForResponse(moduleURL);
    release();
    await (await downloaded).finished();
    // Await module evaluation, including its imports, before checking the route.
    await page.evaluate((url) => import(url).then(() => undefined), request.url());
    assert.equal(await page.locator("#true-pixel-page canvas").count(), 0);
    await page.locator("#pixel-link").click();
    await page.locator("#true-pixel-page [data-cell=output] canvas").waitFor();
  }));

test("an excluded selection cannot export a different current frame", () =>
  withStudio(async (page) => {
    await page.locator("#pixel-link").click();
    const tool = page.locator("#true-pixel-page");
    const frame = tool.locator('.tp-thumb[data-frame="1"]');
    await frame.click();
    await tool.locator('[data-do="exclude"]').click();
    await frame.click();
    await tool.locator('[data-do="export"]').click();
    const dialog = page.locator("dialog[open]").last();
    assert(await dialog.locator('[data-do="raw"]').isDisabled());
    assert(await dialog.locator('[data-do="sheet"]').isEnabled());
    await dialog.locator('[data-do="extra"]').click();
    const formats = dialog.locator("select[name=format]");
    await formats.waitFor();
    assert.equal(await formats.locator('option[value="frame"]').count(), 0);
    assert(await formats.locator('option[value="png"]').count());
  }));

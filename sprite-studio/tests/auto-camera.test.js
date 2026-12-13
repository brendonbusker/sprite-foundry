import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

const camera = (page) =>
  page.evaluate(async () => (await import("./app.js")).captureCamera());
const restore = (page, data) =>
  page.evaluate(async (v) => (await import("./app.js")).restoreCamera(v), data);
const png = (page) =>
  page.locator("#preview-art").evaluate((c) => c.toDataURL());
const art = (page) => page.locator("#preview-art").boundingBox();

async function drag(page, dx, dy) {
  const box = await page.locator("#stage").boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 3 });
  await page.mouse.up();
}

test("Auto Sprite pans in viewport pixels, retains frame alignment and restores cameras", () =>
  withStudio(async (page) => {
    const initial = await camera(page);
    const original = await png(page);
    await page.locator("#zoom-in").click();
    const before = await art(page);
    await drag(page, 75, -38);
    const after = await art(page);
    assert.equal(after.x - before.x, 75);
    assert.equal(after.y - before.y, -38);
    assert.equal(await png(page), original);
    await page.locator("#next").click();
    assert.deepEqual((await camera(page)).pan, { x: 75, y: -38 });
    await page.locator("#prev").click();
    await page.locator("#grid").click();
    const sprite = await camera(page);

    await page.locator("#view-sheet").click();
    await drag(page, -12, 21);
    await page.locator("#view-scene").click();
    await drag(page, 53, 39);
    const scene = await camera(page);
    assert.equal(scene.sceneX, 53);
    assert.deepEqual(scene.sheetPan, { x: -12, y: 21 });
    await restore(page, null);
    assert.deepEqual(await camera(page), initial);
    await restore(page, scene);
    assert.deepEqual(await camera(page), scene);
    await restore(page, sprite);
    assert.equal(
      await page.locator("#grid").getAttribute("aria-pressed"),
      "false",
    );

    await page.locator("#export").click();
    const dialog = page.locator("dialog[open]");
    await dialog.locator("[name=format]").selectOption("frame");
    const pending = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download", exact: true }).click();
    const file = await pending;
    assert.equal(
      (await readFile(await file.path())).toString("base64"),
      original.split(",")[1],
    );
    await dialog.waitFor({ state: "detached" });

    await restore(page, { ...sprite, zoom: 0.5 });
    await page.locator("#play").click();
    await page.waitForFunction(
      () =>
        !document
          .querySelector("#frame-tag")
          .textContent.startsWith("FRAME 01"),
    );
    const small = await art(page);
    await drag(page, -18, 13);
    const moved = await art(page);
    assert.equal(moved.x - small.x, -18);
    assert.equal(moved.y - small.y, 13);
    assert.equal((await camera(page)).zoom, 0.5);
    await page.locator("#play").click();
    await page.locator(".frame-tile").first().click();
    await page.locator("#stage").focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Shift+ArrowDown");
    assert.deepEqual((await camera(page)).pan, { x: 65, y: 7 });
    assert.equal(await png(page), original);
    await page.keyboard.press("Home");
    assert.deepEqual((await camera(page)).pan, initial.pan);
    await drag(page, 22, 9);
    await page.locator("#recenter").click();
    assert.deepEqual((await camera(page)).pan, initial.pan);

    await restore(page, {
      view: "bad",
      zoom: -1,
      grid: 123,
      pan: { x: "9", y: Infinity },
    });
    assert.deepEqual(await camera(page), initial);
    await restore(page, scene);
    await page.locator("#import").click();
    await dialog.locator("[type=file]").setInputFiles({
      name: "new-sprite.png",
      mimeType: "image/png",
      buffer: Buffer.from(original.split(",")[1], "base64"),
    });
    await dialog.getByRole("button", { name: "Import frames" }).click();
    await dialog.waitFor({ state: "detached" });
    const imported = await camera(page);
    assert.deepEqual(imported.pan, initial.pan);
    assert.deepEqual(imported.sheetPan, initial.sheetPan);
    assert.equal(imported.sceneX, 0);
    await drag(page, 15, 20);
    await page.locator("#undo").click();
    assert.equal((await camera(page)).sceneX, 0);
    assert.equal(await page.locator(".frame-tile").count(), 8);
  }));

test(
  "touch and pen drag the Auto Sprite preview and release cleanly on cancellation",
  {
    skip: process.env.TEST_BROWSER && process.env.TEST_BROWSER !== "chromium",
  },
  () =>
    withStudio(async (page) => {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setTouchEmulationEnabled", {
        enabled: true,
        maxTouchPoints: 2,
      });
      await page.setViewportSize({ width: 375, height: 780 });
      const stage = page.locator("#stage");
      await stage.scrollIntoViewIfNeeded();
      const box = await stage.boundingBox();
      const x = Math.round(box.x + box.width / 2),
        y = Math.round(box.y + box.height / 2);
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x, y }],
      });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ x: x - 39, y: y + 32 }],
      });
      await cdp.send("Input.dispatchTouchEvent", {
        type: "touchCancel",
        touchPoints: [],
      });
      assert.deepEqual((await camera(page)).pan, { x: -39, y: 32 });
      assert.equal(
        await stage.evaluate((el) => el.classList.contains("panning")),
        false,
      );
      for (const [type, dx, dy, buttons] of [
        ["mousePressed", 0, 0, 1],
        ["mouseMoved", 15, -10, 1],
        ["mouseReleased", 15, -10, 0],
      ]) {
        await cdp.send("Input.dispatchMouseEvent", {
          type,
          x: x + dx,
          y: y + dy,
          pointerType: "pen",
          button: "left",
          buttons,
        });
      }
      assert.deepEqual((await camera(page)).pan, { x: -24, y: 22 });
      assert.equal(
        await stage.evaluate((el) => el.classList.contains("panning")),
        false,
      );
    }),
);

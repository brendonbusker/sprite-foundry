import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { withStudio } from "./browser.js";

test("a portable Analyzer workspace restores selected sheets, animation timing, hitboxes and exact exports", () =>
  withStudio(async (page) => {
    await page.evaluate(async () => {
      const { mountAnalyzer, prepareAnalyzerProject } = await import(
        "./analyzer.js"
      );
      const { encodeProject, decodeProject } = await import(
        "./project-file.js"
      );
      const colors = ["#ea5c69", "#f6cd60", "#4dbb8e", "#856bea"];
      const frames = colors.map((color, i) => {
        const c = document.createElement("canvas");
        c.width = 18;
        c.height = 16;
        const g = c.getContext("2d");
        g.fillStyle = color;
        g.fillRect(2 + i, 3, 9, 8);
        g.fillStyle = "#18243d";
        g.fillRect(7, 5 + i, 4, 1);
        return c;
      });
      for (const el of [...document.body.children])
        if (el.tagName !== "SCRIPT") el.hidden = true;
      const qa = (window.analyzerFixture = {
        frames,
        prepareAnalyzerProject,
        seedName: "Idle",
        reads: 0,
        mount(prepared) {
          if (this.host) this.host.hidden = true;
          this.host = document.createElement("main");
          this.host.className = "analyzer-fixture";
          document.body.append(this.host);
          this.api = mountAnalyzer(
            this.host,
            {
              getFrames: () => {
                this.reads++;
                return this.frames;
              },
              getName: () => this.seedName,
              getProjectState: () => ({ fps: 11.25, loop: true, columns: 2 }),
            },
            { project: prepared },
          );
        },
        pixels(canvas) {
          const { width, height } = canvas;
          const data = canvas
            .getContext("2d")
            .getImageData(0, 0, width, height).data;
          return {
            width,
            height,
            rgba: btoa(
              Array.from(data, (byte) => String.fromCharCode(byte)).join(""),
            ),
          };
        },
        snapshot() {
          return JSON.parse(
            JSON.stringify(this.api.captureProject(), (_, v) =>
              v instanceof HTMLCanvasElement ? this.pixels(v) : v,
            ),
          );
        },
        async roundtrip() {
          const bytes = await encodeProject({
            analyzer: this.api.captureProject(),
          });
          return prepareAnalyzerProject((await decodeProject(bytes)).analyzer);
        },
      });
      qa.mount(null);
      qa.api.importClips([
        {
          name: "Attack",
          frames: [...frames].reverse(),
          fps: 8.5,
          loop: false,
          columns: 2,
        },
      ]);
    });
    const root = page.locator(".analyzer-fixture:visible");
    const action = (key) => root.locator('[data-a="' + key + '"]').first();
    const field = (key) => root.locator('[data-v="' + key + '"]');
    await root
      .locator("[data-sheet]")
      .first()
      .click({ modifiers: ["Control"] });
    // The first sheet is active and both sheets are in the multi-selection.
    await action("none").click();
    await root.locator(".an-sheet-stage").focus();
    for (const key of [
      "Space",
      "ArrowRight",
      "ArrowRight",
      "Space",
      "ArrowRight",
      "Space",
    ])
      await page.keyboard.press(key);
    await action("section").click();
    await field("secname").fill("Combo");
    await field("secdesc").fill("Counterattack");
    await field("secfps").fill("7.5");
    await field("secrev").check();
    await field("secping").check();
    await field("secloop").uncheck();
    await root.locator("dialog [type=submit]").click();
    await root.locator("[data-tab=combat]").click();
    await action("addbox").click();
    await field("box-damage").fill("23");
    await action("copybox").click();
    await root.getByText("Alignment & preview", { exact: true }).click();
    await root.locator("[data-nudge=right]").click();
    await action("guide").click();
    await root.getByText("Pixel Snap", { exact: true }).click();
    await field("block").selectOption("2");
    await action("snap").click();
    await field("scrub").fill("3");
    await root.getByText("Frame size & format", { exact: true }).click();
    await field("ow").fill("36");
    await field("ow").blur();
    const before = await page.evaluate(() => analyzerFixture.snapshot());
    assert.equal(before.sheets.length, 2);
    assert.equal(before.multi.length, 2);
    assert.equal(before.view.playPos, 3);
    assert.equal(before.view.tab, "combat");
    assert(before.undo);
    async function atlas() {
      const pending = page.waitForEvent("download");
      await action("export").click();
      const buffer = await readFile(await (await pending).path());
      return page.evaluate(async (raw) => {
        const { unzipSync, strFromU8 } = await import("./vendor/fflate.js");
        const files = unzipSync(
          Uint8Array.from(atob(raw), (c) => c.charCodeAt(0)),
        );
        const assets = Object.entries(files).filter(
          ([name]) => name.endsWith(".json") || name.endsWith(".png"),
        );
        return Object.fromEntries(
          await Promise.all(
            assets.map(async ([name, data]) => {
              if (name.endsWith(".json"))
                return [name, JSON.parse(strFromU8(data))];
              const image = new Image();
              image.src = URL.createObjectURL(
                new Blob([data], { type: "image/png" }),
              );
              try {
                await image.decode();
                const canvas = Object.assign(document.createElement("canvas"), {
                  width: image.width,
                  height: image.height,
                });
                canvas.getContext("2d").drawImage(image, 0, 0);
                return [name, analyzerFixture.pixels(canvas)];
              } finally {
                URL.revokeObjectURL(image.src);
              }
            }),
          ),
        );
      }, buffer.toString("base64"));
    }
    const originalExport = await atlas();
    await page.evaluate(async () => {
      const q = analyzerFixture;
      q.prepared = await q.roundtrip();
      q.mount(q.prepared);
    });
    assert.equal(
      await page.evaluate(() => analyzerFixture.reads),
      1,
      "Restoring directly into a fresh instance must skip the Auto Sprite seed",
    );
    assert.deepEqual(
      await page.evaluate(() => analyzerFixture.snapshot()),
      before,
    );
    assert.equal(await field("box-damage").inputValue(), "23");
    assert.equal(await action("play").getAttribute("aria-pressed"), "false");
    assert.deepEqual(await atlas(), originalExport);
    await page.evaluate(async () => {
      const q = analyzerFixture;
      q.api.restoreProject(await q.roundtrip());
    });
    assert.deepEqual(
      await page.evaluate(() => analyzerFixture.snapshot()),
      before,
    );
    await action("undosnap").click();
    assert.deepEqual(
      await page.evaluate(
        () =>
          analyzerFixture.snapshot().sheets[
            analyzerFixture.snapshot().activeSheet
          ].image,
      ),
      before.undo.image,
    );
    const validation = await page.evaluate(() => {
      const q = analyzerFixture,
        broken = q.api.captureProject();
      broken.sheets[0].config.selected = [9999];
      const old = q.api.captureProject().sheets[0].config.selected;
      let rejected = false;
      try {
        q.api.restoreProject(q.prepareAnalyzerProject(broken));
      } catch {
        rejected = true;
      }
      return {
        rejected,
        preserved:
          JSON.stringify(old) ===
          JSON.stringify(q.api.captureProject().sheets[0].config.selected),
      };
    });
    assert.deepEqual(validation, { rejected: true, preserved: true });
    await page.evaluate(() => {
      const q = analyzerFixture;
      q.seedName = "New Auto source";
      q.api.restoreProject(
        q.prepareAnalyzerProject({ version: 1, sheets: [] }),
      );
    });
    assert.equal(await root.locator("[data-sheet]").count(), 0);
    await page.evaluate(() => analyzerFixture.api.restoreProject(null));
    assert.equal(
      await root.locator("[data-sheet] b").innerText(),
      "New Auto source",
    );
  }));

test("restoring an Analyzer project retires a pending image import and pauses a hidden preview", () =>
  withStudio(async (page) => {
    const result = await page.evaluate(async () => {
      const { mountAnalyzer, prepareAnalyzerProject } = await import(
        "./analyzer.js"
      );
      const frame = document.createElement("canvas");
      frame.width = frame.height = 12;
      const host = document.createElement("section");
      document.body.append(host);
      const api = mountAnalyzer(host, {
        getFrames: () => [frame, frame, frame],
        getName: () => "Restored clip",
        getFPS: () => 30,
      });
      for (let i = 0; i < 6; i++)
        host.querySelector('[data-a="zoomin"]').click();
      const stage = host.querySelector(".an-sheet-stage");
      stage.scrollTo(93, 57);
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const prepared = prepareAnalyzerProject(api.captureProject());
      host.querySelector('[data-a="play"]').click();
      const originalDecode = HTMLImageElement.prototype.decode;
      let release, entered;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const started = new Promise((resolve) => {
        entered = resolve;
      });
      const png = await new Promise((resolve) => frame.toBlob(resolve));
      try {
        HTMLImageElement.prototype.decode = async function () {
          const decoded = originalDecode.call(this);
          entered();
          await gate;
          return decoded;
        };
        const drop = new DataTransfer();
        drop.items.add(
          new File([png], "Late upload.png", { type: "image/png" }),
        );
        host.dispatchEvent(
          new DragEvent("drop", {
            dataTransfer: drop,
            bubbles: true,
            cancelable: true,
          }),
        );
        await started;
        host.hidden = true;
        api.onHide();
        const hiddenScroll = api.captureProject().view.scroll;
        api.restoreProject(prepared);
        release();
        await new Promise((resolve) => setTimeout(resolve, 125));
        const saved = api.captureProject();
        return {
          names: saved.sheets.map((s) => s.config.name),
          frame: saved.sheets[0].config.active,
          hiddenScroll,
          restoredScroll: saved.view.scroll,
          playing: host
            .querySelector('[data-a="play"]')
            .getAttribute("aria-pressed"),
        };
      } finally {
        release();
        HTMLImageElement.prototype.decode = originalDecode;
      }
    });
    assert.deepEqual(result, {
      names: ["Restored clip"],
      frame: 0,
      hiddenScroll: { x: 93, y: 57 },
      restoredScroll: { x: 93, y: 57 },
      playing: "false",
    });
  }));

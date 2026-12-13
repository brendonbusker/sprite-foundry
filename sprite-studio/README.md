# Sprite Foundry

A browser-based 2D sprite studio for artwork and animation clips. Imported media, frame processing, palettes, hitboxes and saved assets stay on your device. All three tools work without API keys.

## Run locally

From this folder, run `node serve.mjs` and open [Sprite Foundry](http://127.0.0.1:4173/). Pass a different port as an argument if needed. The app includes its fonts, codecs and foreground-segmentation model. It requires no package installation or build step.

## From Google Flow to a sprite sheet

1. Create a base image in ChatGPT, then animate it in Google Flow and download the clip. The **Prompts** button in Auto Sprite can prepare a base-image or animation prompt and download a reference frame.
2. Open **Auto Sprite → Import motion clip** or drop the video onto the workspace. Preview the clip, mark the start and end, and choose a sample rate or frame count.
   After import, use **Crop** in Auto Sprite or **Crop source** in True Pixel and drag a rectangle around the area to keep. Apply it to one frame or the whole clip. Select **Keep frame size** to clear everything outside the rectangle while preserving the sprite's position in the animation.
   Drag the sprite preview to pan at any zoom. Choose **Recenter** to return to the middle. With the preview focused, the arrow keys pan and **Home** recenters.
3. Open **Background & processing** to key out a screen color or run foreground extraction on your device. Use the alpha controls and alignment settings to refine the frames. Right-click a timeline frame to reposition, exclude, duplicate or download it.
4. Use **True Pixel** to set the output resolution and palette. Choose **Game Boy Advance (GBA)** for a 16- or 256-entry palette derived from the artwork, with one entry reserved for transparency. Choose a dithering method and drag **Dither intensity** to preview it on the current frame. You can also import a video or still image directly into True Pixel.
   **Super Nintendo (SNES)** builds one sprite palette with up to 15 visible colors from the SNES's 32,768-color range and one transparent entry. Leave **Use one palette across all frames** checked for consistent colors throughout the animation. **Alpha cutoff** sets which edge pixels stay visible.
   To clean up leftover specks, choose **Remove color** under the conversion preview and click a pixel in **Pixel Result**. Every matching RGB color becomes transparent across the output frames. Click its hex code under **Removed colors** to restore it.
   If the backdrop shows through holes inside the sprite, drag **Detail & edges → Fill tiny gaps**. On phones, the slider is below the preview. Start at **1 px** for pinholes and raise the limit to **10 px** for larger enclosed gaps. The limit measures the total area of each gap before export scaling. Use the **White** backdrop to inspect the current frame as you drag, or move the slider to **Off** to compare.
5. Use **Sprite Analyzer → Animation** to select frames, define sections and adjust hitboxes. Drag the sheet to pan or use **Fit** to recenter. To repeat the opening pose at the end of a loop, click the first thumbnail in **Frame sequence**, choose **Copy frame**, click the last frame in the grid and choose **Paste after**. Keep pasting at other positions or choose **Done pasting** to resume grid selection. **Undo** reverses an insertion. Save a sprite set to retain analyzer work.
6. Export a transparent PNG sheet, a sheet with atlas data or individual frames. Use **Asset library** to keep named versions across sessions in this browser.
   To share an animation, choose **True Pixel → Export → Animated GIF**, then pick a **GIF backdrop**. Leave it on **Transparent** for game assets, or choose a solid color, checkerboard, scene or custom color to bake it into every GIF frame.

Video decoding uses the browser's supported codecs. Browser storage belongs to the current app address and browser profile. Export the assets you want to keep independently.

## Save or open a project

Choose **Project → Download project** to save a portable `.spritefoundry` file. It includes the current Auto Sprite animation and original video when available, along with your Analyzer sheets, selections and hitboxes. True Pixel keeps its source, crop history, palette and dither settings, and any finished conversion. Open it on another device with **Project → Open project**. The studio restores the tool and frame you were editing. Opening a project replaces the workspace in that tab.

## Browser tests

Start the local studio with `node serve.mjs`. In a second terminal, run the following from `sprite-studio/tests` with Node.js 20 or newer.

```sh
npm ci
npx playwright install chromium
npm test
```

The tests use a fresh browser profile. They import a generated sequence, crop it, transfer selected frames through Analyzer and True Pixel, compare the exported PNG with the preview, and check navigation and keyboard controls. Set `STUDIO_URL` to run against a deployed copy. Install the corresponding Playwright browser and set `TEST_BROWSER=firefox` or `TEST_BROWSER=webkit` to run the same checks with a different engine.

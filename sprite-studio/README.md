# Sprite Foundry

A browser-based 2D sprite studio for artwork and animation clips. Imported media, frame processing, palettes, hitboxes and saved assets stay on your device. All three tools work without API keys.

## Run locally

From this folder, run `node serve.mjs` and open [Sprite Foundry](http://127.0.0.1:4173/). Pass a different port as an argument if needed. The app includes its fonts, codecs and foreground-segmentation model. It requires no package installation or build step.

## From Google Flow to a sprite sheet

1. Create a base image in ChatGPT, then animate it in Google Flow and download the clip. The **Prompts** button in Auto Sprite can prepare a base-image or animation prompt and download a reference frame.
2. Open **Auto Sprite → Import motion clip** or drop the video onto the workspace. Preview the clip, mark the start and end, and choose a sample rate or frame count.
3. Open **Background & processing** to key out a screen color or run foreground extraction on your device. Use the alpha controls and alignment settings to refine the frames. Right-click a timeline frame to reposition, exclude, duplicate or download it.
4. Use **True Pixel** when you want to convert the sequence to a lower pixel resolution, choose a palette and apply dithering. The conversion can also start directly from a video or still image.
5. Use **Sprite Analyzer** to select frames, define animation sections and adjust hitboxes. Save a sprite set to retain analyzer work.
6. Export a transparent PNG sheet, a sheet with atlas data or individual frames. Use **Asset library** to keep named versions across sessions in this browser.

Video decoding uses the browser's supported codecs. Browser storage belongs to the current app address and browser profile. Export the assets you want to keep independently.

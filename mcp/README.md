# Sprite Foundry local MCP

Give Codex the local path to a Google Flow MP4 and describe the sprite you want. The server runs Sprite Foundry’s video importer, True Pixel converter, atlas packer and GIF encoder in headless Chromium on your computer. Codex can see a contact sheet, inspect a frame at pixel scale, and show animated previews in chat.

## Set up Codex

Use Node.js 22.12 or newer and a local checkout of the entire Sprite Foundry repository. From the repository root, run the following in Bash or zsh.

```sh
npm ci --prefix mcp
npm --prefix mcp run install-browser
codex mcp add sprite-foundry -- "$(command -v node)" "$PWD/mcp/server.mjs"
codex mcp get sprite-foundry
```

On Windows, the registration command in PowerShell is `codex mcp add sprite-foundry -- (Get-Command node).Source (Resolve-Path mcp/server.mjs).Path`. On a minimal Linux machine, Playwright may also ask for system libraries. From `mcp/`, run `npx playwright install --with-deps chromium`.

Open a new local Codex chat and ask it to list Sprite Foundry’s palettes. The registration uses absolute paths so the server is available from your game projects. If you move the checkout, register its new path. After pulling updates, repeat the npm and browser installation commands when the lockfile changes. [Codex MCP configuration](https://developers.openai.com/codex/mcp/)

For long clips or the neural cutout mode, you can give renders up to ten minutes by adding `tool_timeout_sec = 600` to the existing `[mcp_servers.sprite-foundry]` section in your Codex `config.toml`.

## Try a clip

> Use Sprite Foundry on the attached MP4. Sample at 20 FPS. Key out green, make each frame 256 × 144, and use the NES palette with ordered Bayer dithering at 20%. Save the transparent sheet in my game’s assets folder and show me the animation on white. Keep that first sheet exactly as requested. If you find pinholes, try gap fill in a separate folder, inspect the changes, and show me both GIFs.

Supply a file path accessible on the same computer as the MCP. The web studio and a Google Flow account are optional for a clip you already have.

| Tool | Use |
| --- | --- |
| `list_sprite_settings` | Discover supported palettes, chroma modes, dither settings, GIF backdrops and defaults. |
| `render_sprite` | Give it an absolute `inputPath`, a new absolute `outputDir`, and `settings`. It writes the sheet, atlas, GIF, labeled contact sheet and render report. |
| `inspect_frame` | Open a numbered frame from a completed render. Optionally specify a crop in output pixels, an integer zoom and a backdrop. Frames start at 1. |

For reproducible comparisons, keep the same settings and change only `gapFillMaxArea` for the second render. Its value is the maximum area of each enclosed transparent gap in output pixels (0–10). The report records how many pixels were filled per frame. Use a white GIF backdrop to judge gaps while the game sheet retains transparency. Each render gets its own folder so the original stays available.

Use `sheet.png` and `sheet.json` together in your game. The JSON gives the frame rectangles and durations. Play `preview.gif` to check the motion, or inspect the frames labeled in `contact-sheet.png`. `report.json` records the effective settings and per-frame repair counts. The MCP returns preview images to the agent for visual inspection.

## Run the integration tests

After installing the dependencies and browser, run `npm test --prefix mcp`. The tests start the stdio server as an MCP client would and send a small green-screen H.264 clip through export and inspection.

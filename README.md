# Sprite Foundry

Auto Sprite, Sprite Analyzer, and True Pixel run in the browser. Import a motion clip, remove its background, convert it to a pixel palette, and export a game-ready sprite sheet.

[Open Sprite Foundry](https://brendonbusker.github.io/sprite-foundry/)

## Run locally

Run `node sprite-studio/serve.mjs` from the repository root, then open [the local studio](http://127.0.0.1:4173/). The [studio guide](sprite-studio/README.md) covers the workflow from a Google Flow clip to a sprite sheet.

## Use Sprite Foundry from Codex

Use `$sprite-prompt-director` with a reference sprite to draft a Google Flow animation prompt or a Nano Banana image-edit prompt. The [Sprite Prompt Director skill](.agents/skills/sprite-prompt-director/SKILL.md) uses the reference as the ceiling for anatomy, costume detail and shading.

The [local MCP server](mcp/README.md) lets Codex turn a clip on your computer into a transparent PNG sheet, a JSON atlas, and an animated GIF using the same conversion and export code as the studio. Codex can inspect individual frames and compare cleanup variants before you choose an asset.

## Deploy to GitHub Pages

Select **GitHub Actions** in the repository’s **Settings → Pages**. The [Pages workflow](.github/workflows/pages.yml) publishes `sprite-studio/dist` when changes to the app or workflow reach `main`. To redeploy an existing commit, choose **Run workflow** in the Actions tab.

Each deployment runs the browser regression suite and tests the packaged site at the `/sprite-foundry/` path before publishing. After publication, the workflow compares the live files with the uploaded build and opens the expected release in a fresh Chromium session. It imports and crops frames, transfers them through Sprite Analyzer and True Pixel, and compares the downloaded PNG with the preview.

Wait for the live browser check to pass before announcing a release. If a live check fails, investigate the failing file or interaction, restore a working release, and repeat the checks on the public site.

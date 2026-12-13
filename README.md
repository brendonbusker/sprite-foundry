# Sprite Foundry

Auto Sprite, Sprite Analyzer, and True Pixel run in the browser. Import a motion clip, remove its background, convert it to a pixel palette, and export a game-ready sprite sheet.

[Open Sprite Foundry](https://brendonbusker.github.io/sprite-foundry/)

## Run locally

Run `node sprite-studio/serve.mjs` from the repository root, then open [the local studio](http://127.0.0.1:4173/). The [studio guide](sprite-studio/README.md) covers the workflow from a Google Flow clip to a sprite sheet.

## Deploy to GitHub Pages

Select **GitHub Actions** in the repository’s **Settings → Pages**. The [Pages workflow](.github/workflows/pages.yml) publishes `sprite-studio/dist` when changes to the app or workflow reach `main`. To redeploy an existing commit, choose **Run workflow** in the Actions tab.

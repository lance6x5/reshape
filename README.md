# Reshape

Reshape is an image and PDF toolkit that runs entirely on your device. It makes images smaller, converts them between JPEG, WebP and PNG, resizes, turns, flips and crops them, and builds PDFs from them. Nothing is uploaded.

Use it online: https://lance6x5.github.io/reshape/

## What it does, and what it doesn't

- **Compress and convert.** JPEG, WebP or PNG output, with a quality slider and a size estimate that updates as you move it.
- **Resize** by percent, or to pixels with the proportions locked (or not).
- **Turn and flip.** Orientation tags from phone cameras are applied to the pixels, so the result looks right everywhere.
- **Crop** with a draggable frame, in free or fixed shapes (square, 4:3, 3:2, 16:9). Arrow keys work too.
- **Metadata is removed.** Every export is drawn again from the pixels, so EXIF, GPS and other tags are not written.
- **Batches.** Add as many images as you like, see each one's size before and after, and download them one by one or as a ZIP.
- **Images to PDF.** One page per image, on A4, US Letter, or a page that fits each image.

Merging and splitting existing PDFs is not part of Reshape. Use Fileward for that.

## Run it

- **Windows:** double-click `start.cmd`. It uses Node.js if it's installed, and otherwise the PowerShell server built into Windows.
- **Mac or Linux:** double-click `start.command`, or run `./start.command`. It needs Node.js 22 or later.
- **Anywhere with Node.js:** `node scripts/serve.mjs` (or `npm run serve`), then open http://localhost:5247/.

The app has to be opened through its server. Browsers block its scripts when a page is opened straight from the folder.

After the first visit the app works offline: the service worker keeps the app's files on the device.

## Test it

```
npm test                  # unit tests (Node built-ins only)
npm run typecheck         # type check of the JavaScript (uses the TypeScript copy inside VS Code)
npm run test:browser      # headless Chrome or Edge: real mouse and keyboard, sub-path, phone size, offline
```

`npm run test:browser` needs Chrome or Edge installed. Set `CHROME_PATH` to use another browser. A browser test fails on any console error, any 404, and any request that leaves the app.

## Share it

Everything is plain files: no build step and no packages. Copy the folder, or publish it with GitHub Pages from the main branch (the `.nojekyll` file tells Pages to serve every file as it is).

Versions follow the rule in `CHANGELOG.md`: a new feature gets a minor version, a fix or a wording change a patch version, and every change gets its own entry. `package.json`, `src/version.js` and `sw.js` carry the same version; the unit tests check that they agree.

## Files

- `index.html`, `src/styles.css`: the page and its darkroom look (a light table and a darkroom theme, reduced-motion support).
- `fonts/`: the Syne and Manrope fonts, stored with the app (see `THIRD-PARTY-NOTICES.md`).
- `src/app.js`: the page's logic. `src/main.js` starts it and registers the offline cache.
- `src/core/`: pure logic with unit tests: ZIP and PDF writers, CRC-32, EXIF orientation, the eight orientations and crop maths, resize rules, file names, and saved settings.
- `src/image/`: decoding and drawing with canvas.
- `src/ui/`: the before and after loupe, the frame counter, count-up numbers, celebration, and theme.
- `sw.js`, `manifest.webmanifest`, `icons/`: offline cache and install support.
- `scripts/`: the local server, the type check, and the browser test runner.
- `tests/unit/`, `tests/browser/`: the tests.

Copyright © 2026 Silverlight DevTech. All rights reserved. See `LICENSE`.

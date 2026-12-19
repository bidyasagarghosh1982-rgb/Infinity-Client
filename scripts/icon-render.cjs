// Rasterizes the per-size icon SVGs written by scripts/build-icon.mjs into transparent PNGs.
// Runs inside Electron (scripts/build-icon.mjs spawns it) so the icon is drawn by the same
// Chromium that paints the launcher, instead of a separate native image library.
//
// One offscreen window is reused for every size: Windows gets unhappy creating a chain of
// tiny transparent windows, and reloading a page in a window that is already warm is both
// faster and reliable.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const tmpDir = args[0];
const sizes = (args[1] || '').split(',').filter(Boolean).map(Number);

if (!tmpDir || sizes.length === 0) {
  console.error('[icon] usage: electron scripts/icon-render.cjs <tmpDir> <sizes>');
  process.exit(2);
}

app.disableHardwareAcceleration();
app.commandLine.appendSwitch('force-device-scale-factor', '1');

function html(svg, size) {
  return (
    '<!doctype html><html><head><meta charset="utf-8"><style>' +
    'html,body{margin:0;padding:0;background:transparent;overflow:hidden}' +
    `svg{display:block;width:${size}px;height:${size}px}` +
    '</style></head><body>' +
    svg +
    '</body></html>'
  );
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

app
  .whenReady()
  .then(async () => {
    const largest = Math.max(...sizes);
    const win = new BrowserWindow({
      width: largest,
      height: largest,
      useContentSize: true,
      show: false,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      transparent: true,
      backgroundColor: '#00000000',
      webPreferences: { offscreen: true, backgroundThrottling: false }
    });

    for (const size of sizes) {
      const svg = fs.readFileSync(path.join(tmpDir, `icon-${size}.svg`), 'utf8');
      const pagePath = path.join(tmpDir, `page-${size}.html`);
      fs.writeFileSync(pagePath, html(svg, size), 'utf8');

      let image = null;
      for (let attempt = 1; attempt <= 3 && !image; attempt += 1) {
        if (attempt > 1) await wait(150);
        await win.loadFile(pagePath);
        await wait(200); // let the offscreen frame paint before it is read back
        const shot = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
        if (!shot.isEmpty()) image = shot;
      }
      if (!image) throw new Error(`empty capture at ${size}px`);

      const png = image.toPNG();
      const actual = image.getSize();
      fs.writeFileSync(path.join(tmpDir, `icon-${size}.png`), png);
      console.log(`[icon] ${size}px -> ${actual.width}x${actual.height}, ${png.length} bytes`);
    }

    win.destroy();
    app.quit();
  })
  .catch((err) => {
    console.error('[icon] render failed:', err && err.message ? err.message : err);
    app.exit(1);
  });

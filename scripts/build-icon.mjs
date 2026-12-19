// Builds the Windows application icon from the launcher's cube brand mark.
//
//   build/icon.svg  - 512px master artwork (the mark used in the title bar)
//   build/icon-<n>.png - one render per Windows size (optical sizes for 16/24)
//   build/icon.ico  - 16, 24, 32, 48, 64, 128, 256 in a single .ico
//   build/icon.png  - 512px PNG for packagers that want a raster source
//
// The artwork is the same mark the title bar draws (.brand-mark): a rounded tile with the
// purple -> cyan Infinity gradient and the white cube from src/components/Icons.tsx (Cube).
// Rendering happens in Electron (scripts/icon-render.cjs) so each size is rasterized by
// Chromium at its real pixel size rather than downscaled from one bitmap.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const outDir = path.join(root, 'build');
const RENDER_SIZES = [16, 24, 32, 48, 64, 128, 256];
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const MASTER_SIZE = 512;

// Cube geometry and brand colours come from the app itself, not from a redraw.
const CUBE = {
  body: 'M12 2.9 20.6 7.8v8.4L12 21.1 3.4 16.2V7.8L12 2.9Z',
  yEdges: 'M3.4 7.8 12 12.7l8.6-4.9',
  stem: 'M12 12.7v8.4',
  back: 'm7.7 5.4 8.6 4.9'
};
const BRAND_FROM = '#8b5cf6'; // --accent
const BRAND_TO = '#22d3ee'; // --accent-2

/**
 * One SVG per output size. 16 and 24 px are drawn optically larger with a heavier stroke,
 * because a 24-unit wireframe scaled straight down turns to mush in a taskbar.
 */
function iconSvg(size) {
  const optical = size <= 24;
  const scale = optical ? 16.4 : 14.6;
  const stroke = optical ? 2.35 : 1.7;
  const inset = optical ? 6 : 16;
  const box = 512 - inset * 2;
  const radius = optical ? 106 : 112;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0.04" y1="0" x2="0.86" y2="0.96">
      <stop offset="0" stop-color="${BRAND_FROM}"/>
      <stop offset="0.58" stop-color="#7c5cf0"/>
      <stop offset="1" stop-color="${BRAND_TO}"/>
    </linearGradient>
    <linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.20"/>
      <stop offset="0.55" stop-color="#ffffff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <rect x="${inset}" y="${inset}" width="${box}" height="${box}" rx="${radius}" fill="url(#bg)"/>
  <rect x="${inset}" y="${inset}" width="${box}" height="${box}" rx="${radius}" fill="url(#sheen)"/>
  <g transform="translate(256 256) scale(${scale}) translate(-12 -12)" fill="none" stroke="#ffffff" stroke-width="${stroke}" stroke-linejoin="round" stroke-linecap="round">
    <path d="${CUBE.body}" fill="#ffffff" fill-opacity="0.17"/>
    <path d="${CUBE.yEdges}"/>
    <path d="${CUBE.stem}"/>
    <path d="${CUBE.back}" opacity="0.5"/>
  </g>
</svg>
`;
}

/** Packs PNG frames into a .ico container (PNG-compressed entries, supported since Vista). */
function packIco(frames) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(frames.length, 4);

  const directory = Buffer.alloc(16 * frames.length);
  let offset = header.length + directory.length;
  frames.forEach((frame, index) => {
    const at = index * 16;
    const dim = frame.size >= 256 ? 0 : frame.size;
    directory.writeUInt8(dim, at); // width
    directory.writeUInt8(dim, at + 1); // height
    directory.writeUInt8(0, at + 2); // palette colours
    directory.writeUInt8(0, at + 3); // reserved
    directory.writeUInt16LE(1, at + 4); // colour planes
    directory.writeUInt16LE(32, at + 6); // bits per pixel
    directory.writeUInt32LE(frame.png.length, at + 8);
    directory.writeUInt32LE(offset, at + 12);
    offset += frame.png.length;
  });

  return Buffer.concat([header, directory, ...frames.map((f) => f.png)]);
}

async function renderPngs(tmpDir, sizes) {
  const electron = (await import('electron')).default;
  const script = path.join(root, 'scripts', 'icon-render.cjs');
  for (const size of sizes) {
    fs.writeFileSync(path.join(tmpDir, `icon-${size}.svg`), iconSvg(size));
  }
  await new Promise((resolve, reject) => {
    const child = spawn(electron, [script, tmpDir, sizes.join(',')], { stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`icon renderer exited with ${code}`))));
  });
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'infinity-icon-'));

  try {
    const wanted = [...new Set([...RENDER_SIZES, MASTER_SIZE])];
    await renderPngs(tmpDir, wanted);

    const frames = ICO_SIZES.map((size) => ({
      size,
      png: fs.readFileSync(path.join(tmpDir, `icon-${size}.png`))
    }));
    fs.writeFileSync(path.join(outDir, 'icon.ico'), packIco(frames));
    fs.copyFileSync(path.join(tmpDir, `icon-${MASTER_SIZE}.png`), path.join(outDir, 'icon.png'));
    fs.writeFileSync(path.join(outDir, 'icon.svg'), iconSvg(MASTER_SIZE));
    for (const size of RENDER_SIZES) {
      fs.copyFileSync(path.join(tmpDir, `icon-${size}.png`), path.join(outDir, `icon-${size}.png`));
    }

    const icoBytes = fs.statSync(path.join(outDir, 'icon.ico')).size;
    console.log(`[icon] build/icon.ico ${ICO_SIZES.join('/')} (${icoBytes} bytes)`);
    console.log('[icon] build/icon.png 512px, build/icon.svg master');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('[icon] failed:', err && err.message ? err.message : err);
  process.exit(1);
});

// Builds the application icon's files from its sources in packages/desktop/assets: PNGs of every
// size in assets/png/, a Windows icon (icon.ico) and a macOS icon (icon.icns). The generated files
// are committed; run this again after changing an SVG:
//
//   node scripts/build-icons.mjs
//
// There are two drawings: icon-16.svg, placed on the 16 px pixel grid by hand, for every size up
// to 16 px, and icon.svg for the larger ones. Each is drawn by Electron's Chromium at the size it
// is used (so small sizes are rasterized from the vector, not scaled down from a large bitmap);
// Electron needs a display, so on Linux without one run it under `xvfb-run -a`. The ICO and ICNS containers are written here: both simply hold
// the PNGs (PNG entries are valid in ICO files since Windows Vista and in ICNS since OS X 10.7).
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const assets = path.resolve(here, '..', 'packages', 'desktop', 'assets');
const pngDir = path.join(assets, 'png');

/** Every PNG written; the ICO holds those up to 256 px. */
const SIZES = [16, 24, 32, 48, 64, 128, 256, 512];
const ICO_SIZES = SIZES.filter((size) => size <= 256);
/** ICNS entry types holding PNG data, with their size in pixels. */
const ICNS_TYPES = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic11', 32], // 16 pt at 2x
  ['ic12', 64], // 32 pt at 2x
  ['ic13', 256], // 128 pt at 2x
  ['ic14', 512], // 256 pt at 2x
];

/** The largest size drawn from the pixel-placed drawing, `icon-16.svg`. */
const SMALL_MAX = 16;

const pngPath = (size) => path.join(pngDir, `icon-${size}.png`);

/** Inside Electron: draws the SVG at every size and writes the PNGs, then quits. */
async function renderPngs() {
  const { BrowserWindow, app } = await import('electron');
  await app.whenReady();
  try {
    const toUrl = async (file) =>
      `data:image/svg+xml;base64,${(await readFile(path.join(assets, file))).toString('base64')}`;
    const small = await toUrl('icon-16.svg');
    const large = await toUrl('icon.svg');
    const window = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
    await window.loadURL('about:blank');
    const urls = await window.webContents.executeJavaScript(`(async () => {
      const load = async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image;
      };
      const small = await load(${JSON.stringify(small)});
      const large = await load(${JSON.stringify(large)});
      return ${JSON.stringify(SIZES)}.map((size) => {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const image = size <= ${SMALL_MAX} ? small : large;
        canvas.getContext('2d').drawImage(image, 0, 0, size, size);
        return canvas.toDataURL('image/png');
      });
    })()`);
    await mkdir(pngDir, { recursive: true });
    for (const [index, size] of SIZES.entries()) {
      const data = Buffer.from(urls[index].slice(urls[index].indexOf(',') + 1), 'base64');
      await writeFile(pngPath(size), data);
    }
    window.destroy();
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
}

/** An ICO file holding `images` (PNG data) of the given sizes. */
function icoFile(images) {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // 1 = icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  for (const [index, { size, data }] of images.entries()) {
    const entry = 6 + 16 * index;
    header.writeUInt8(size >= 256 ? 0 : size, entry); // 0 means 256
    header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
    header.writeUInt8(0, entry + 2); // no palette
    header.writeUInt8(0, entry + 3);
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(data.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += data.length;
  }
  return Buffer.concat([header, ...images.map((image) => image.data)]);
}

/** An ICNS file holding `entries` (an entry type and PNG data each). */
function icnsFile(entries) {
  const chunks = entries.map(({ type, data }) => {
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  });
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(8 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), 4);
  return Buffer.concat([head, ...chunks]);
}

if (process.versions.electron) {
  // Not awaited: Electron only becomes ready once its main module has finished loading.
  void renderPngs();
} else {
  const { electronEnv, electronExecutable, run } = await import('./lib.mjs');
  const code = await run(electronExecutable(), [fileURLToPath(import.meta.url)], {
    env: electronEnv(),
  });
  if (code !== 0) {
    console.error(`Electron could not draw the icon (exit ${code}).`);
    process.exit(code);
  }
  const png = new Map();
  for (const size of SIZES) png.set(size, await readFile(pngPath(size)));
  await writeFile(
    path.join(assets, 'icon.ico'),
    icoFile(ICO_SIZES.map((size) => ({ size, data: png.get(size) }))),
  );
  await writeFile(
    path.join(assets, 'icon.icns'),
    icnsFile(ICNS_TYPES.map(([type, size]) => ({ type, data: png.get(size) }))),
  );
  console.log(`Wrote ${SIZES.length} PNGs, icon.ico and icon.icns to ${assets}`);
}

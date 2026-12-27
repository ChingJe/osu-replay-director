// The files the site serves, made from the originals the app was photographed into: WebP copies of
// each picture at the widths its pages show it, the PNGs the README links to, and the list of them
// that the site build reads. Originals in `frames/` are cut from rendered frames at one device pixel
// per pixel; the others were taken at two.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { FFMPEG } from '../test-support/ffmpeg.ts';
import { MANIFEST } from '../site/.vitepress/pictures.ts';
import { widthsFor } from '../site/.vitepress/slots.ts';
import { pngSize } from './site-png.mjs';

/** Lossy quality of a picture that does not compress well without loss. */
const QUALITY = '92';
/** Without loss is kept when it is at most this much larger, or smaller than `ALWAYS`. */
const LOSSLESS_FACTOR = 1.6;
const ALWAYS = 40_000;

function ffmpeg(args, what) {
  const all = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', ...args];
  const result = spawnSync(FFMPEG, all, { encoding: 'utf8', windowsHide: true });
  if (result.status !== 0) {
    throw new Error(`ffmpeg could not write ${what}: ${result.stderr ?? result.error}`);
  }
}

/** Writes `source` at `width` × `height` to `file`, without loss when that costs little. */
function webp(source, width, height, file) {
  const scale = `scale=${width}:${height}:flags=lanczos+accurate_rnd+full_chroma_int`;
  const lossless = `${file}.lossless.webp`;
  const exact = ['-pix_fmt', 'bgra', '-c:v', 'libwebp', '-lossless', '1'];
  ffmpeg(['-i', source, '-vf', scale, ...exact, '-compression_level', '6', lossless], file);
  const small = ['-pix_fmt', 'yuv420p', '-c:v', 'libwebp', '-quality', QUALITY];
  ffmpeg(['-i', source, '-vf', scale, ...small, '-compression_level', '6', file], file);
  if (statSync(lossless).size <= Math.max(ALWAYS, statSync(file).size * LOSSLESS_FACTOR)) {
    rmSync(file);
    renameSync(lossless, file);
  } else {
    rmSync(lossless);
  }
}

/** The original of the picture `name`, with the device pixels of one of its CSS pixels. */
function originalOf(originals, name) {
  for (const [file, density] of [
    [path.join(originals, `${name}.png`), 2],
    [path.join(originals, 'frames', `${name}.png`), 1],
  ]) {
    if (existsSync(file)) return { file, density };
  }
  return null;
}

/**
 * Makes (or remakes) the served pictures of `out` from `originals`: those of `shots` (a name and
 * the slot it stands in) and those the README links to. A picture without an original is left out.
 * The videos of the home page and their still pictures (`hero*`, `home-*`) are not touched.
 * @param {{ originals: string, out: string, shots: { name: string, slot: string }[],
 *   readme: readonly string[], copies: Record<string, string> }} of
 * @returns {number} how many files were written
 */
export function buildPictures({ originals, out, shots, readme, copies }) {
  mkdirSync(out, { recursive: true });
  for (const file of readdirSync(out)) {
    if (/\.(png|webp)$/.test(file) && !/^(hero|home-)/.test(file)) rmSync(path.join(out, file));
  }
  const manifest = {};
  let made = 0;
  for (const name of new Set(shots.map((shot) => shot.name))) {
    const original = originalOf(originals, name);
    if (original === null) continue;
    const full = pngSize(original.file);
    const width = Math.round(full.width / original.density);
    const height = Math.round(full.height / original.density);
    const slots = shots.filter((shot) => shot.name === name).map((shot) => shot.slot);
    const widths = [...new Set(slots.flatMap((slot) => widthsFor(width, full.width, slot)))];
    widths.sort((a, b) => a - b);
    for (const to of widths) {
      const rows = Math.round((full.height * to) / full.width);
      webp(original.file, to, rows, path.join(out, `${name}-${to}.webp`));
      made++;
    }
    manifest[name] = { width, height, widths };
  }
  for (const name of readme) {
    const original = originalOf(originals, copies[name] ?? name);
    if (original === null) continue;
    const scale = `scale=iw/${original.density}:-1:flags=lanczos+accurate_rnd+full_chroma_int`;
    const png = ['-pix_fmt', 'rgb24', '-compression_level', '9', '-pred', 'mixed'];
    ffmpeg(['-i', original.file, '-vf', scale, ...png, path.join(out, `${name}.png`)], name);
    made++;
  }
  writeFileSync(path.join(out, MANIFEST), `${JSON.stringify(manifest)}\n`);
  return made;
}

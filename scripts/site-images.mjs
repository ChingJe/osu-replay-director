// The WebP copies of the site's pictures: `<name>.webp` at the PNG's size and, for a wide one,
// `<name>-800.webp`. The PNG files stay: the README and older releases link to them.
import { spawnSync } from 'node:child_process';
import { FFMPEG } from '../test-support/ffmpeg.ts';
import { readPictures } from '../site/.vitepress/pictures.ts';
import path from 'node:path';

const SMALL_WIDTH = 800;
const QUALITY = '82';

/**
 * The copies to make of one picture, each with the ffmpeg filter it needs.
 * @param {string} name
 * @param {number} width
 * @returns {{ file: string, filter: string | null }[]}
 */
export function webpCopies(name, width) {
  const full = { file: `${name}.webp`, filter: null };
  if (width <= SMALL_WIDTH) return [full];
  return [full, { file: `${name}-800.webp`, filter: `scale=${SMALL_WIDTH}:-2:flags=lanczos` }];
}

/** Makes (or remakes) the copies of every PNG in `folder`; throws when ffmpeg fails. */
export function makeWebpCopies(folder) {
  let made = 0;
  for (const [name, { width }] of Object.entries(readPictures(folder))) {
    for (const { file, filter } of webpCopies(name, width)) {
      const args = ['-hide_banner', '-loglevel', 'error', '-y'];
      args.push('-i', path.join(folder, `${name}.png`));
      if (filter !== null) args.push('-vf', filter);
      args.push('-c:v', 'libwebp', '-quality', QUALITY, '-compression_level', '6');
      args.push(path.join(folder, file));
      const result = spawnSync(FFMPEG, args, { encoding: 'utf8', windowsHide: true });
      if (result.status !== 0) {
        throw new Error(`ffmpeg could not write ${file}: ${result.stderr ?? result.error}`);
      }
      made++;
    }
  }
  return made;
}

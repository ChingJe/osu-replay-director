// The screenshots of the manual site: the pages mark each place with `<Shot name="..." />`, the
// home page with `<HomePicture picture="..." />`, and the picture of a name is
// `site/public/screenshots/<name>.png`.
//
// Usage:
//   node scripts/site-shots.mjs            lists the names that have no picture yet; exits 1 if any
//   node scripts/site-shots.mjs --list     prints every picture of the pages as JSON
//                                          ([{ page, name, caption, home }], pages relative to
//                                          site/; a home picture's caption is its alt text)
//   node scripts/site-shots.mjs --run      takes every picture and the video: drives the app
//                                          through e2e/site-screenshots.e2e.ts
//                                          (`npm run site:shots`), then makes the WebP copies
//
// The command that publishes the site is meant to refuse while the first form fails.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { root, run } from './lib.mjs';
import { makeWebpCopies } from './site-images.mjs';

const SITE = path.join(root, 'site');
const SCREENSHOTS = path.join(SITE, 'public', 'screenshots');

/** What the script makes beside the pictures of the pages, from site/public. */
const OTHER_FILES = ['screenshots/hero.mp4', 'screenshots/hero.webp', 'social-preview.png'];

/** The value of attribute `attribute` in the tag text `tag`, or null. */
function attributeOf(tag, attribute) {
  const match = new RegExp(`\\s${attribute}\\s*=\\s*"([^"]*)"`).exec(tag);
  return match === null ? null : match[1];
}

/** Every picture of the pages of the site, whatever the order of a tag's attributes. */
function listShots() {
  const pages = readdirSync(SITE, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter(
      (file) =>
        file.endsWith('.md') &&
        !file.startsWith('.vitepress/') &&
        !file.startsWith('node_modules/') &&
        !file.startsWith('public/'),
    )
    .sort();
  const shots = [];
  for (const page of pages) {
    const text = readFileSync(path.join(SITE, page), 'utf8');
    for (const [tag, element] of text.matchAll(/<(Shot|HomePicture)\b[^>]*>/g)) {
      const home = element === 'HomePicture';
      shots.push({
        page,
        name: attributeOf(tag, home ? 'picture' : 'name'),
        caption: attributeOf(tag, home ? 'alt' : 'caption'),
        home,
      });
    }
  }
  return shots;
}

if (process.argv.includes('--run')) {
  // Through the end-to-end runner, which builds the app and provides the virtual display.
  process.exitCode = await run(
    process.execPath,
    [path.join(root, 'scripts', 'test-e2e.mjs'), 'e2e/site-screenshots.e2e.ts'],
    { cwd: root, env: { ...process.env, ORD_SITE_SHOTS: '1', ORD_MUTE_AUDIO: '1' } },
  );
  // Also after a failed step, so that the pictures that were taken are shown as they are now.
  console.log(`${makeWebpCopies(SCREENSHOTS)} WebP copies made.`);
} else if (process.argv.includes('--list')) {
  console.log(JSON.stringify(listShots()));
} else {
  const missing = listShots().filter(
    ({ name }) => name === null || !existsSync(path.join(SCREENSHOTS, `${name}.png`)),
  );
  for (const file of OTHER_FILES) {
    if (!existsSync(path.join(SITE, 'public', file)))
      missing.push({ page: 'index.md', name: file });
  }
  for (const { page, name } of missing) console.log(`${page}: ${name}`);
  console.log(`${missing.length} screenshot(s) missing.`);
  process.exitCode = missing.length === 0 ? 0 : 1;
}

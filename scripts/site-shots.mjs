// The pictures of the manual site, marked on its pages with `<Shot name>` and `<HomePicture picture>`.
// Usage: node scripts/site-shots.mjs [--list | --run [pictures|video]]
//   (no option) lists what is not made yet and exits 1 then; the publish command refuses with it
//   --list      prints the pictures of the pages as JSON ([{ page, name, caption, home }])
//   --run       takes them and the home page video through the app, then makes the WebP copies
import { copyFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { root, run } from './lib.mjs';
import { makeWebpCopies } from './site-images.mjs';
import { PICTURE_COPIES, README_PICTURES } from './site-readme-pictures.mjs';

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

/** The files that drive the app, in the order they run; `--run <name>` runs one of them. */
const RUNS = { pictures: 'e2e/site-screenshots.e2e.ts', video: 'e2e/site-video.e2e.ts' };

if (process.argv.includes('--run')) {
  const asked = process.argv.slice(process.argv.indexOf('--run') + 1);
  const unknown = asked.filter((name) => !(name in RUNS));
  if (unknown.length > 0) {
    console.error(`Unknown part "${unknown[0]}": ${Object.keys(RUNS).join(' or ')}.`);
    process.exit(2);
  }
  process.exitCode = 0;
  // One after the other, each with its own start of the app: together they take too much memory.
  for (const name of asked.length > 0 ? asked : Object.keys(RUNS)) {
    // Through the end-to-end runner, which builds the app and provides the virtual display.
    const code = await run(
      process.execPath,
      [path.join(root, 'scripts', 'test-e2e.mjs'), RUNS[name]],
      { cwd: root, env: { ...process.env, ORD_SITE_SHOTS: '1', ORD_MUTE_AUDIO: '1' } },
    );
    process.exitCode ||= code;
  }
  for (const [copy, of] of Object.entries(PICTURE_COPIES)) {
    const source = path.join(SCREENSHOTS, `${of}.png`);
    if (existsSync(source)) copyFileSync(source, path.join(SCREENSHOTS, `${copy}.png`));
  }
  // Also after a failed step, so that the pictures that were taken are shown as they are now.
  console.log(`${makeWebpCopies(SCREENSHOTS)} WebP copies made.`);
} else if (process.argv.includes('--list')) {
  console.log(JSON.stringify(listShots()));
} else {
  const missing = listShots().filter(
    ({ name }) => name === null || !existsSync(path.join(SCREENSHOTS, `${name}.png`)),
  );
  for (const name of README_PICTURES) {
    const listed = missing.some((entry) => entry.name === name);
    if (!listed && !existsSync(path.join(SCREENSHOTS, `${name}.png`))) {
      missing.push({ page: 'README.md', name });
    }
  }
  for (const file of OTHER_FILES) {
    if (!existsSync(path.join(SITE, 'public', file)))
      missing.push({ page: 'index.md', name: file });
  }
  for (const { page, name } of missing) console.log(`${page}: ${name}`);
  console.log(`${missing.length} screenshot(s) missing.`);
  process.exitCode = missing.length === 0 ? 0 : 1;
}

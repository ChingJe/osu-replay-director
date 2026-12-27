// The pictures of the manual site, marked on its pages with `<Shot name>` and `<HomePicture picture>`.
// Usage: node scripts/site-shots.mjs [--list | --run [pictures|video] | --derive]
//   (no option) lists what is not made yet and exits 1 then; the publish command refuses with it
//   --list      prints the pictures of the pages as JSON ([{ page, name, caption, home, slot }])
//   --run       takes them and the home page video through the app, then does --derive
//   --derive    makes the files the site serves from the originals in site/originals
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { root, run } from './lib.mjs';
import { buildPictures } from './site-images.mjs';
import { PICTURE_COPIES, README_PICTURES } from './site-readme-pictures.mjs';
import { HERO_FILES } from '../site/.vitepress/hero.ts';
import { VERTICAL_FILES } from '../site/.vitepress/vertical.ts';
import { readPictures } from '../site/.vitepress/pictures.ts';
import { rowSlot } from '../site/.vitepress/slots.ts';

const SITE = path.join(root, 'site');

/** What the script makes beside the pictures of the pages, from site/public. */
const OTHER_FILES = [
  ...[HERO_FILES, VERTICAL_FILES].flatMap(Object.values).map((file) => `screenshots/${file}`),
  'social-preview.png',
];

/** The value of attribute `attribute` in the tag text `tag`, or null. */
function attributeOf(tag, attribute) {
  const match = new RegExp(`\\s${attribute}\\s*=\\s*"([^"]*)"`).exec(tag);
  return match === null ? null : match[1];
}

/** The slot of the `<Shot>` or `<HomePicture>` tag found at `at` of the page `text`. */
function slotOf(tag, text, at, home) {
  if (home) return attributeOf(tag, 'tab') === null ? 'export' : 'home';
  // Without the values, so that a caption with the word in it is not taken for the attribute.
  if (/\sside[\s/>=]/.test(tag.replace(/"[^"]*"/g, '""'))) return 'side';
  for (const row of text.matchAll(/<ShotRow>[\s\S]*?<\/ShotRow>/g)) {
    if (at > row.index && at < row.index + row[0].length) {
      return rowSlot(row[0].match(/<Shot\s/g).length);
    }
  }
  return 'doc';
}

/** Every picture of the pages of the site in `site`, whatever the order of a tag's attributes. */
export function listShots(site = SITE) {
  const pages = readdirSync(site, { recursive: true, encoding: 'utf8' })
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
    const text = readFileSync(path.join(site, page), 'utf8');
    for (const found of text.matchAll(/<(Shot|HomePicture)\b[^>]*>/g)) {
      const [tag, element] = found;
      const home = element === 'HomePicture';
      shots.push({
        page,
        name: attributeOf(tag, home ? 'picture' : 'name'),
        caption: attributeOf(tag, home ? 'alt' : 'caption'),
        home,
        slot: slotOf(tag, text, found.index, home),
      });
    }
  }
  return shots;
}

/** What of the site in `site` is not made yet, as `{ page, name }`. */
export function missingFiles(site = SITE) {
  const served = path.join(site, 'public', 'screenshots');
  const pictures = readPictures(served);
  const made = (name) =>
    pictures[name]?.widths.every((width) => existsSync(path.join(served, `${name}-${width}.webp`)));
  const missing = listShots(site)
    .filter(({ name }) => name === null || made(name) !== true)
    .map(({ page, name }) => ({ page, name }));
  for (const name of README_PICTURES) {
    if (!existsSync(path.join(served, `${name}.png`))) {
      missing.push({ page: 'README.md', name: `screenshots/${name}.png` });
    }
  }
  for (const file of OTHER_FILES) {
    if (!existsSync(path.join(site, 'public', file)))
      missing.push({ page: 'index.md', name: file });
  }
  return missing;
}

/** Makes the served pictures from the originals the app was photographed into. */
function derive() {
  const made = buildPictures({
    originals: path.join(SITE, 'originals'),
    out: path.join(SITE, 'public', 'screenshots'),
    shots: listShots(),
    readme: README_PICTURES,
    copies: PICTURE_COPIES,
  });
  console.log(`${made} picture files made.`);
}

/** The files that drive the app, in the order they run; `--run <name>` runs one of them. */
const RUNS = { pictures: 'e2e/site-screenshots.e2e.ts', video: 'e2e/site-video.e2e.ts' };

async function takeThrough(asked) {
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
  // Also after a failed step, so that the pictures that were taken are shown as they are now.
  derive();
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.includes('--run')) {
    await takeThrough(process.argv.slice(process.argv.indexOf('--run') + 1));
  } else if (process.argv.includes('--derive')) {
    derive();
  } else if (process.argv.includes('--list')) {
    console.log(JSON.stringify(listShots()));
  } else {
    const missing = missingFiles();
    for (const { page, name } of missing) console.log(`${page}: ${name}`);
    console.log(`${missing.length} screenshot(s) missing.`);
    process.exitCode = missing.length === 0 ? 0 : 1;
  }
}

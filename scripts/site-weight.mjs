// How much a reader downloads from the built site (`site/.vitepress/dist`), against its limits.
// Text files count compressed with gzip, pictures, fonts and the video as they are.
//
// Usage: node scripts/site-weight.mjs [dist folder]   exits 1 when a limit is passed
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { root } from './lib.mjs';
import { SITE_BASE } from '../site/.vitepress/site-config.ts';

export const LIMITS = { opening: 400_000, wholeHome: 800_000, video: 3_000_000 };

/** The faces a page in English draws with, which the browser fetches without a preload. */
const LATIN_FONT = /url\(([^)"']*-latin\.[^)"']*woff2)\)/g;

const attribute = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/**
 * What one page asks for: when it opens (the page, what it preloads, its style sheets and fonts,
 * the first picture, unless a video stands before it) and after that, scrolled to its end (the other pictures that are not behind a
 * tab).
 */
export function pageRequests(html) {
  const opening = new Set();
  const scrolled = new Set();
  let pictureSeen = false;
  // What is in `noscript` is not asked for with scripting on.
  const read = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  for (const [tag, element] of read.matchAll(/<(link|script|img|video)\b[^>]*>/g)) {
    if (element === 'link') {
      const rel = attribute(tag, 'rel') ?? '';
      if (/preload|stylesheet/.test(rel)) opening.add(attribute(tag, 'href'));
    } else if (element === 'script') {
      opening.add(attribute(tag, 'src'));
    } else if (element === 'video') {
      opening.add(attribute(tag, 'poster'));
      pictureSeen = true;
    } else if (attribute(tag, 'data-deferred') === undefined) {
      // A picture is held back until it is near the screen; the first of a page may be on it.
      const held = attribute(tag, 'data-src');
      if (held === undefined || !pictureSeen) opening.add(held ?? attribute(tag, 'src'));
      else scrolled.add(held);
      pictureSeen ||= held !== undefined;
    }
  }
  opening.delete(undefined);
  scrolled.delete(undefined);
  return { opening: [...opening], scrolled: [...scrolled] };
}

/** The size of every page of `dist` and of its video, in bytes. */
export function weigh(dist, base = SITE_BASE) {
  const sizes = new Map();
  const size = (url) => {
    if (!url.startsWith(base)) return 0;
    if (!sizes.has(url)) {
      const file = path.join(dist, decodeURIComponent(url.slice(base.length)));
      const text = /\.(js|css|html)$/.test(file);
      sizes.set(url, text ? gzipSync(readFileSync(file)).length : statSync(file).size);
    }
    return sizes.get(url);
  };
  const sum = (urls) => urls.reduce((total, url) => total + size(url), 0);

  const pages = readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.html'))
    .sort()
    .map((file) => {
      const html = readFileSync(path.join(dist, file), 'utf8');
      const { opening, scrolled } = pageRequests(html);
      for (const url of opening.filter((entry) => entry.endsWith('.css'))) {
        const css = readFileSync(path.join(dist, url.slice(base.length)), 'utf8');
        for (const [, font] of css.matchAll(LATIN_FONT)) {
          if (!font.includes('italic') && !opening.includes(font)) opening.push(font);
        }
      }
      const atOpening = gzipSync(html).length + sum(opening);
      const after = sum(scrolled.filter((url) => !opening.includes(url)));
      return {
        page: file.split(path.sep).join('/'),
        opening: atOpening,
        whole: atOpening + after,
      };
    });
  const video = path.join(dist, 'screenshots', 'hero.mp4');
  return { pages, video: existsSync(video) ? statSync(video).size : 0 };
}

/** The limits a measured site passes, one line each. */
export function overLimits({ pages, video }) {
  const kb = (bytes) => `${Math.ceil(bytes / 1000)} KB`;
  const lines = [];
  const check = (what, bytes, limit) => {
    if (bytes > limit) lines.push(`${what}: ${kb(bytes)}, the limit is ${kb(limit)}`);
  };
  for (const { page, opening, whole } of pages) {
    check(`${page} when it opens`, opening, LIMITS.opening);
    if (page === 'index.html') check(`${page} scrolled to its end`, whole, LIMITS.wholeHome);
  }
  check('the home page video', video, LIMITS.video);
  return lines;
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  const measured = weigh(process.argv[2] ?? path.join(root, 'site', '.vitepress', 'dist'));
  const home = measured.pages.find(({ page }) => page === 'index.html');
  const heaviest = measured.pages.reduce((a, b) => (b.opening > a.opening ? b : a));
  console.log(
    `Site weight: home ${home?.opening} B opening, ${home?.whole} B scrolled; heaviest page ${heaviest.page} ${heaviest.opening} B; video ${measured.video} B.`,
  );
  const over = overLimits(measured);
  for (const line of over) console.error(`Too heavy: ${line}`);
  process.exitCode = over.length === 0 ? 0 : 1;
}

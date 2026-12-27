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

export const LIMITS = {
  opening: 500_000,
  wholeHome: 800_000,
  videos: {
    'hero.mp4': 12_000_000,
    'hero-720.mp4': 6_000_000,
    'home-vertical.mp4': 3_800_000,
    'home-vertical-720.mp4': 1_500_000,
  },
};

/** A desktop screen and the margin pictures are asked for ahead of it, CSS pixels. */
const FIRST_SCREEN = 900 + 200;

/** The faces a page in English draws with, which the browser fetches without a preload. */
const LATIN_FONT = /url\(([^)"']*-latin\.[^)"']*woff2)\)/g;

const attribute = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/**
 * What one page asks for: when it opens (the page, what it preloads, its style sheets and fonts,
 * the pictures that may be on the first screen) and after that, scrolled to its end (the other
 * pictures that are not behind a tab). The words between pictures are not counted, so more
 * pictures count as on the first screen than really are.
 */
export function pageRequests(html) {
  const opening = new Set();
  const scrolled = new Set();
  /** How far down the pictures seen so far reach, and where the last row of them starts. */
  let bottom = 0;
  let row = 0;
  // What is in `noscript` is not asked for with scripting on.
  const read = html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '');
  for (const [tag, element] of read.matchAll(/<(link|script|img|video)\b[^>]*>/g)) {
    const held = attribute(tag, 'data-src');
    if (element === 'link') {
      const rel = attribute(tag, 'rel') ?? '';
      if (/preload|stylesheet/.test(rel)) opening.add(attribute(tag, 'href'));
    } else if (element === 'script') {
      opening.add(attribute(tag, 'src'));
    } else if (element === 'video') {
      // The home page's first video fills the first screen.
      bottom = Math.max(bottom, FIRST_SCREEN);
    } else if (held === undefined) {
      opening.add(attribute(tag, 'src'));
    } else if (attribute(tag, 'data-deferred') === undefined) {
      if (attribute(tag, 'data-beside') === undefined) {
        const width = Number(attribute(tag, 'width'));
        const shown = Number(attribute(tag, 'data-shown'));
        row = bottom;
        bottom += (Number(attribute(tag, 'height')) * Math.min(width, shown)) / width;
      }
      (row < FIRST_SCREEN ? opening : scrolled).add(held);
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
  const videos = Object.fromEntries(
    Object.keys(LIMITS.videos).map((name) => {
      const file = path.join(dist, 'screenshots', name);
      return [name, existsSync(file) ? statSync(file).size : 0];
    }),
  );
  return { pages, videos };
}

/** The limits a measured site passes, one line each. */
export function overLimits({ pages, videos }) {
  const kb = (bytes) => `${Math.ceil(bytes / 1000)} KB`;
  const lines = [];
  const check = (what, bytes, limit) => {
    if (bytes > limit) lines.push(`${what}: ${kb(bytes)}, the limit is ${kb(limit)}`);
  };
  for (const { page, opening, whole } of pages) {
    check(`${page} when it opens`, opening, LIMITS.opening);
    if (page === 'index.html') check(`${page} scrolled to its end`, whole, LIMITS.wholeHome);
  }
  for (const [name, limit] of Object.entries(LIMITS.videos)) {
    check(`the home page video ${name}`, videos[name], limit);
  }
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
    `Site weight: home ${home?.opening} B opening, ${home?.whole} B scrolled; heaviest page ${heaviest.page} ${heaviest.opening} B; videos ${Object.values(measured.videos).join(' and ')} B.`,
  );
  const over = overLimits(measured);
  for (const line of over) console.error(`Too heavy: ${line}`);
  process.exitCode = over.length === 0 ? 0 : 1;
}

/** What `scripts/site-weight.mjs` counts of a built site, and the limits it holds it to. */

import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface Measured {
  pages: { page: string; opening: number; whole: number }[];
  videos: Record<string, number>;
}

const { pageRequests, weigh, overLimits, LIMITS } = (await import(
  new URL('../site-weight.mjs', import.meta.url).href
)) as {
  pageRequests: (html: string) => { opening: string[]; scrolled: string[] };
  weigh: (dist: string, base: string) => Measured;
  overLimits: (measured: Measured) => string[];
  LIMITS: { opening: number; wholeHome: number; videos: Record<string, number> };
};

/** A picture held back until it is near, `height` CSS pixels high as it is shown. */
const held = (name: string, height: number, more = '') =>
  `<img src="data:image/svg+xml,x" data-src="/b/screenshots/${name}.webp" data-shown="400" width="800" height="${height * 2}"${more}>`;

const HTML = [
  '<link rel="preload stylesheet" href="/b/assets/style.css" as="style">',
  '<link rel="modulepreload" href="/b/assets/theme.js">',
  '<link rel="icon" href="/b/icon.svg">',
  '<script type="module" src="/b/assets/app.js"></script>',
  held('now', 700),
  '<noscript><img src="/b/screenshots/never.webp"></noscript>',
  held('tab', 700, ' data-deferred="tab"'),
  held('next', 700),
  held('beside', 700, ' data-beside="1"'),
  held('later', 100),
].join('\n');

describe('the download size of the site', () => {
  let dist = '';

  const put = (file: string, content: string | Buffer) => {
    mkdirSync(path.dirname(path.join(dist, file)), { recursive: true });
    writeFileSync(path.join(dist, file), content);
  };

  beforeAll(() => {
    dist = mkdtempSync(path.join(tmpdir(), 'site-weight-'));
    put('index.html', HTML);
    put(
      'assets/style.css',
      'a{src:url(/b/assets/inter-roman-latin.x.woff2),url(/b/assets/inter-italic-latin.x.woff2),url(/b/assets/inter-roman-greek.x.woff2)}',
    );
    put('assets/theme.js', '');
    put('assets/app.js', '');
    // Random bytes, so that compressing them could not be mistaken for counting them.
    put('assets/inter-roman-latin.x.woff2', randomBytes(20_000));
    put('screenshots/next.webp', randomBytes(30_000));
    put('screenshots/beside.webp', randomBytes(30_000));
    put('screenshots/now.webp', randomBytes(40_000));
    put('screenshots/later.webp', randomBytes(50_000));
    put('screenshots/hero-720.mp4', randomBytes(30_000));
    put('screenshots/hero.mp4', randomBytes(60_000));
  });

  afterAll(() => {
    rmSync(dist, { recursive: true, force: true });
  });

  it('takes the pictures that may be on the first screen as asked for at once', () => {
    const { opening, scrolled } = pageRequests(HTML);
    expect(opening).toEqual([
      '/b/assets/style.css',
      '/b/assets/theme.js',
      '/b/assets/app.js',
      '/b/screenshots/now.webp',
      '/b/screenshots/next.webp',
      '/b/screenshots/beside.webp',
    ]);
    expect(scrolled).toEqual(['/b/screenshots/later.webp']);
  });

  it('takes the video to fill the first screen', () => {
    const still = '<video preload="none"></video><img src="/b/screenshots/hero.webp">';
    expect(pageRequests(`${still}${held('under', 10)}`)).toEqual({
      opening: ['/b/screenshots/hero.webp'],
      scrolled: ['/b/screenshots/under.webp'],
    });
  });

  it('adds up the files, with the latin upright fonts the style sheet names', () => {
    const { pages, videos } = weigh(dist, '/b/');
    const [home] = pages;
    // The font, the three pictures of the first screen, and a little compressed text.
    expect(home!.opening).toBeGreaterThan(120_000);
    expect(home!.opening).toBeLessThan(121_000);
    expect(home!.whole - home!.opening).toBe(50_000);
    expect(videos).toEqual({
      'hero.mp4': 60_000,
      'hero-720.mp4': 30_000,
      'home-vertical.mp4': 0,
      'home-vertical-720.mp4': 0,
    });
  });

  it('names what passes a limit', () => {
    const within = { page: 'guide/a.html', opening: LIMITS.opening, whole: 9e9 };
    const home = { page: 'index.html', opening: 1, whole: LIMITS.wholeHome };
    const videos = LIMITS.videos;
    expect(overLimits({ pages: [within, home], videos })).toEqual([]);
    const over = overLimits({
      pages: [
        { ...within, opening: LIMITS.opening + 1 },
        { ...home, whole: LIMITS.wholeHome + 1 },
      ],
      videos: { ...videos, 'hero-720.mp4': videos['hero-720.mp4']! + 1 },
    });
    expect(over).toHaveLength(3);
    expect(over[0]).toContain('guide/a.html');
    expect(over[1]).toContain('index.html');
    expect(over[2]).toContain('hero-720.mp4');
  });
});

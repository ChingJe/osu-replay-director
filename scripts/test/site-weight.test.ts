/** What `scripts/site-weight.mjs` counts of a built site, and the limits it holds it to. */

import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface Measured {
  pages: { page: string; opening: number; whole: number }[];
  video: number;
}

const { pageRequests, weigh, overLimits, LIMITS } = (await import(
  new URL('../site-weight.mjs', import.meta.url).href
)) as {
  pageRequests: (html: string) => { opening: string[]; scrolled: string[] };
  weigh: (dist: string, base: string) => Measured;
  overLimits: (measured: Measured) => string[];
  LIMITS: { opening: number; wholeHome: number; video: number };
};

const HTML = [
  '<link rel="preload stylesheet" href="/b/assets/style.css" as="style">',
  '<link rel="modulepreload" href="/b/assets/theme.js">',
  '<link rel="icon" href="/b/icon.svg">',
  '<script type="module" src="/b/assets/app.js"></script>',
  '<video preload="none" poster="/b/screenshots/hero.webp"></video>',
  '<img src="data:image/svg+xml,x" data-src="/b/screenshots/now.webp">',
  '<noscript><img src="/b/screenshots/never.webp"></noscript>',
  '<img src="data:image/svg+xml,x" data-src="/b/screenshots/later.webp">',
  '<img src="data:image/svg+xml,x" data-src="/b/screenshots/tab.webp" data-deferred="tab">',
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
    put('screenshots/hero.webp', randomBytes(30_000));
    put('screenshots/now.webp', randomBytes(40_000));
    put('screenshots/later.webp', randomBytes(50_000));
    put('screenshots/hero.mp4', randomBytes(60_000));
  });

  afterAll(() => {
    rmSync(dist, { recursive: true, force: true });
  });

  it('tells what a page asks for at once, on scrolling, and only when a tab is chosen', () => {
    const { opening, scrolled } = pageRequests(HTML);
    expect(opening).toEqual([
      '/b/assets/style.css',
      '/b/assets/theme.js',
      '/b/assets/app.js',
      '/b/screenshots/hero.webp',
    ]);
    expect(scrolled).toEqual(['/b/screenshots/now.webp', '/b/screenshots/later.webp']);
  });

  it('counts the first picture as shown at once on a page without a video above it', () => {
    const { opening, scrolled } = pageRequests(HTML.replace(/<video.*\n/, ''));
    expect(opening).toContain('/b/screenshots/now.webp');
    expect(scrolled).toEqual(['/b/screenshots/later.webp']);
  });

  it('adds up the files, with the latin upright fonts the style sheet names', () => {
    const { pages, video } = weigh(dist, '/b/');
    const [home] = pages;
    // The font, the still picture of the video, and a little compressed text.
    expect(home!.opening).toBeGreaterThan(50_000);
    expect(home!.opening).toBeLessThan(51_000);
    expect(home!.whole - home!.opening).toBe(90_000);
    expect(video).toBe(60_000);
  });

  it('names what passes a limit', () => {
    const within = { page: 'guide/a.html', opening: LIMITS.opening, whole: 9e9 };
    const home = { page: 'index.html', opening: 1, whole: LIMITS.wholeHome };
    expect(overLimits({ pages: [within, home], video: LIMITS.video })).toEqual([]);
    const over = overLimits({
      pages: [
        { ...within, opening: LIMITS.opening + 1 },
        { ...home, whole: LIMITS.wholeHome + 1 },
      ],
      video: LIMITS.video + 1,
    });
    expect(over).toHaveLength(3);
    expect(over[0]).toContain('guide/a.html');
    expect(over[1]).toContain('index.html');
    expect(over[2]).toContain('video');
  });
});

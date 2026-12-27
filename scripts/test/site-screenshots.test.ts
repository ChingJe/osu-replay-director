/**
 * The pages of the user manual site mark where a screenshot goes with
 * `<Shot name="..." caption="..." />`. `scripts/site-shots.mjs` reads those tags (the screenshot
 * script and the publish check use it too), so a name has to be a valid file name, used once and
 * prefixed with its page's name, and every tag needs a caption. The home page's `<HomePicture>`
 * shows pictures of other pages too, so only the last of these rules is for them.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

interface Shot {
  readonly page: string;
  readonly name: string | null;
  readonly caption: string | null;
  /** On the home page, which shows pictures other pages name. */
  readonly home: boolean;
}

const { missingFiles } = (await import(new URL('../site-shots.mjs', import.meta.url).href)) as {
  missingFiles: (site: string) => { page: string; name: string }[];
};

const { README_PICTURES, PICTURE_COPIES } = (await import(
  new URL('../site-readme-pictures.mjs', import.meta.url).href
)) as { README_PICTURES: string[]; PICTURE_COPIES: Record<string, string> };

const shots = JSON.parse(
  execFileSync(process.execPath, [path.join(ROOT, 'scripts/site-shots.mjs'), '--list'], {
    encoding: 'utf8',
    windowsHide: true,
  }),
) as Shot[];

describe('screenshot placeholders of the manual site', () => {
  it('are found on the pages', () => {
    expect(shots.length).toBeGreaterThan(0);
  });

  it('are named like files, after the page they are on', () => {
    for (const { page, name } of shots.filter((shot) => !shot.home)) {
      expect(name, page).toMatch(/^[a-z0-9]+(-[a-z0-9]+)+$/);
      const stem = path.basename(page, '.md');
      expect(name?.startsWith(`${stem}-`), `${name} on ${page}`).toBe(true);
    }
  });

  it('are used once each', () => {
    const names = shots.filter((shot) => !shot.home).map((shot) => shot.name);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it('have a caption', () => {
    for (const { page, name, caption } of shots) {
      expect(caption, `${name} on ${page}`).toBeTruthy();
    }
  });

  it('are reported missing until every file is there, the video among them', () => {
    const site = mkdtempSync(path.join(tmpdir(), 'site-missing-'));
    const put = (file: string, content = '') => {
      mkdirSync(path.dirname(path.join(site, file)), { recursive: true });
      writeFileSync(path.join(site, file), content);
    };
    try {
      put('guide/a.md', '<Shot name="a-b" caption="B" />\n');
      put(
        'public/screenshots/pictures.json',
        JSON.stringify({ 'a-b': { width: 10, height: 10, widths: [10, 20] } }),
      );
      const videos = [
        'hero.mp4',
        'hero-720.mp4',
        'hero.webp',
        'hero-1920.webp',
        'home-vertical.mp4',
        'home-vertical-720.mp4',
        'home-vertical.webp',
        'home-vertical-wide.webp',
      ];
      const files = ['a-b-10.webp', ...README_PICTURES.map((name) => `${name}.png`), ...videos];
      for (const file of files) put(`public/screenshots/${file}`);
      put('public/social-preview.png');
      // One width of the picture is not made.
      expect(missingFiles(site).map((entry) => entry.name)).toEqual(['a-b']);
      put('public/screenshots/a-b-20.webp');
      expect(missingFiles(site)).toEqual([]);
      // Any file of the videos that is not there stops the publishing.
      for (const video of videos) {
        rmSync(path.join(site, 'public/screenshots', video));
        expect(missingFiles(site).map((entry) => entry.name)).toEqual([`screenshots/${video}`]);
        put(`public/screenshots/${video}`);
      }
    } finally {
      rmSync(site, { recursive: true, force: true });
    }
  });

  it('include every picture the README links to, taken by a step or copied from one', () => {
    const readme = readFileSync(path.join(ROOT, 'README.md'), 'utf8');
    for (const [, name] of readme.matchAll(/screenshots\/([a-z0-9-]+)\.png/g)) {
      expect(README_PICTURES).toContain(name);
    }
    const names = shots.map((shot) => shot.name);
    for (const name of README_PICTURES) expect(names).toContain(PICTURE_COPIES[name] ?? name);
  });
});

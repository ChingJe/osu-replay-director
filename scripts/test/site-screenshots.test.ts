/**
 * The pages of the user manual site mark where a screenshot goes with
 * `<Shot name="..." caption="..." />`. `scripts/site-shots.mjs` reads those tags (the screenshot
 * script and the publish check use it too), so a name has to be a valid file name, used once and
 * prefixed with its page's name, and every tag needs a caption. The home page's `<HomePicture>`
 * shows pictures of other pages too, so only the last of these rules is for them.
 */

import { execFileSync } from 'node:child_process';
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
});

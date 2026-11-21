/**
 * The pages of the user manual site mark where a screenshot goes with `<Shot name="..." caption="..." />`;
 * the screenshot script reads the names from the pages and saves each picture under it, so a name
 * has to be a valid file name and used once.
 */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../site');

/** The `<Shot>` names of every page, with the page they are on. */
function shots(): { page: string; name: string }[] {
  const found: { page: string; name: string }[] = [];
  const pages = readdirSync(SITE, { recursive: true, encoding: 'utf8' }).filter(
    (file) =>
      file.endsWith('.md') && !file.includes('node_modules') && !file.startsWith('.vitepress'),
  );
  for (const page of pages) {
    const text = readFileSync(path.join(SITE, page), 'utf8');
    for (const match of text.matchAll(/<Shot\s+name="([^"]*)"/g)) {
      found.push({ page, name: match[1]! });
    }
  }
  return found;
}

describe('screenshot placeholders of the manual site', () => {
  it('are named like files, after the page they are on', () => {
    const list = shots();
    expect(list.length).toBeGreaterThan(0);
    for (const { page, name } of list) {
      expect(name, page).toMatch(/^[a-z0-9]+(-[a-z0-9]+)+$/);
      const stem = path.basename(page, '.md');
      expect(name.startsWith(`${stem}-`), `${name} on ${page}`).toBe(true);
    }
  });

  it('are used once each', () => {
    const names = shots().map((shot) => shot.name);
    expect(names.filter((name, index) => names.indexOf(name) !== index)).toEqual([]);
  });

  it('give every placeholder a caption', () => {
    for (const page of readdirSync(path.join(SITE, 'guide'))) {
      const text = readFileSync(path.join(SITE, 'guide', page), 'utf8');
      for (const tag of text.match(/<Shot\b[^>]*>/g) ?? []) expect(tag).toMatch(/caption="[^"]+"/);
    }
  });
});

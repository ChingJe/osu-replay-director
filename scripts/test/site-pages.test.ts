/** The list of the manual's pages, which the sidebar and the home page are made from. */

import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MANUAL_GROUPS } from '../../site/.vitepress/pages.ts';

const SITE = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../site');

const written = ['guide', 'reference']
  .flatMap((folder) =>
    readdirSync(path.join(SITE, folder))
      .filter((file) => file.endsWith('.md'))
      // A page that only sends an old address on is not listed.
      .filter(
        (file) => !/location\.replace\(/.test(readFileSync(path.join(SITE, folder, file), 'utf8')),
      )
      .map((file) => `/${folder}/${file.slice(0, -'.md'.length)}`),
  )
  .sort();

describe('the pages of the manual', () => {
  it('are all listed once, and every one listed is written', () => {
    const listed = MANUAL_GROUPS.flatMap((group) => group.pages.map((page) => page.link)).sort();
    expect(listed).toEqual(written);
  });
});

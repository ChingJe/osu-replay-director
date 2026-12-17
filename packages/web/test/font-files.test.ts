/// <reference types="node" />
/**
 * The fonts shipped with the application: each font a theme can name has its faces declared in
 * the style sheet, every font file is used and starts like a WOFF2 file, and every font has its
 * licence next to it and its entry in the third-party notices.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '@ord/core';

const FONTS = fileURLToPath(new URL('../src/fonts/', import.meta.url));
const CSS = readFileSync(fileURLToPath(new URL('../src/fonts.css', import.meta.url)), 'utf8');
const NOTICES = readFileSync(
  fileURLToPath(new URL('../../../THIRD_PARTY_NOTICES.md', import.meta.url)),
  'utf8',
);
const FILES = readdirSync(FONTS);
const WOFF2 = FILES.filter((name) => name.endsWith('.woff2'));
const LICENSES = FILES.filter((name) => name.endsWith('-LICENSE.txt'));

/** The `@font-face` rules of the style sheet: family, style and the file they load. */
function faces(): { family: string; style: string; file: string }[] {
  return [...CSS.matchAll(/@font-face\s*{([^}]*)}/g)].map((rule) => {
    const body = rule[1]!;
    return {
      family: /font-family:\s*'([^']+)'/.exec(body)![1]!,
      style: /font-style:\s*(\w+)/.exec(body)![1]!,
      file: /url\('\.\/fonts\/([^']+)'\)/.exec(body)![1]!,
    };
  });
}

/** The CSS family the video text draws a font in. */
const FAMILY: Readonly<Record<string, string>> = {
  outfit: 'Outfit',
  'saira-semi-condensed': 'Saira Semi Condensed',
  nunito: 'Nunito',
  newsreader: 'Newsreader',
  'jetbrains-mono': 'JetBrains Mono',
};

describe('the shipped fonts', () => {
  it('declare every font a theme can name (Inter is loaded by the application)', () => {
    const families = new Set(faces().map((face) => face.family));
    for (const id of FONT_IDS) {
      if (id !== 'inter') expect(families.has(FAMILY[id]!), id).toBe(true);
    }
  });

  it('declare the italic of Newsreader, in both subsets', () => {
    const italic = faces().filter((f) => f.family === 'Newsreader' && f.style === 'italic');
    expect(italic.map((face) => face.file).sort()).toEqual([
      'Newsreader-Italic-latin-ext.woff2',
      'Newsreader-Italic-latin.woff2',
    ]);
    const upright = faces().filter((f) => f.family === 'Newsreader' && f.style === 'normal');
    expect(upright.map((face) => face.file).sort()).toEqual([
      'Newsreader-latin-ext.woff2',
      'Newsreader-latin.woff2',
    ]);
  });

  it('declare JetBrains Mono, the first font of the interface monospace stack, in both subsets', () => {
    const mono = faces().filter((face) => face.family === 'JetBrains Mono');
    expect(mono.map((face) => face.file).sort()).toEqual([
      'JetBrainsMono-latin-ext.woff2',
      'JetBrainsMono-latin.woff2',
    ]);
    const tokens = readFileSync(
      fileURLToPath(new URL('../src/ui/tokens.css', import.meta.url)),
      'utf8',
    );
    expect(/--font-mono:\s*'JetBrains Mono'/.test(tokens)).toBe(true);
  });

  it('load files that exist, and use every font file there is (Inter by script)', () => {
    const used = new Set(faces().map((face) => face.file));
    for (const file of used) expect(WOFF2, file).toContain(file);
    for (const file of WOFF2) {
      if (file !== 'InterVariable.woff2') expect(used.has(file), file).toBe(true);
    }
  });

  it('are WOFF2 files', () => {
    for (const file of WOFF2) {
      expect(readFileSync(`${FONTS}${file}`).subarray(0, 4).toString('latin1'), file).toBe('wOF2');
    }
  });

  it('have a licence file for each family, which is the SIL Open Font License 1.1', () => {
    for (const name of [
      'Inter',
      'JetBrainsMono',
      'Outfit',
      'SairaSemiCondensed',
      'Nunito',
      'Newsreader',
    ]) {
      const file = `${name}-LICENSE.txt`;
      expect(LICENSES, file).toContain(file);
      expect(readFileSync(`${FONTS}${file}`, 'utf8'), file).toContain(
        'SIL OPEN FONT LICENSE Version 1.1',
      );
    }
    // Every font file belongs to a family with a licence file.
    for (const file of WOFF2) {
      const family = file.split(/[-.]/)[0]!.replace('InterVariable', 'Inter');
      expect(LICENSES, file).toContain(`${family}-LICENSE.txt`);
    }
  });

  it('are listed in the third-party notices with their source and files', () => {
    for (const heading of [
      'Inter',
      'JetBrains Mono',
      'Outfit',
      'Saira Semi Condensed',
      'Nunito',
      'Newsreader',
    ]) {
      expect(NOTICES, heading).toContain(`### ${heading}\n`);
    }
    const newsreader = NOTICES.slice(NOTICES.indexOf('### Newsreader\n'));
    expect(newsreader).toContain('https://github.com/productiontype/Newsreader');
    expect(newsreader).toContain('SIL Open Font License 1.1');
    for (const file of WOFF2.filter((name) => name.startsWith('Newsreader'))) {
      expect(newsreader, file).toContain(file);
    }
  });
});

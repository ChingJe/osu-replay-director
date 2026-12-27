/** Keeps the pages of the user guide short enough to read. */

import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const GUIDE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site/guide');

const MAX_WORDS = 150;
const MAX_PARAGRAPHS = 3;

/** Sections that may be longer, as `page.md: heading`. */
const EXCEPTIONS: readonly string[] = [];

interface Section {
  readonly name: string;
  words: number;
  /** The longest run of paragraphs with nothing else between them. */
  paragraphs: number;
}

const wordsOf = (text: string): number =>
  text
    .replace(/<[^>]*>/g, ' ')
    .replace(/\]\([^)]*\)/g, ']')
    .split(/\s+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

/** Takes out what does not count: the front matter, code, Details and pictures with their captions. */
function withoutExtras(page: string): string {
  return page
    .replace(/\r\n/g, '\n')
    .replace(/^---\n[\s\S]*?\n---\n/, '')
    .replace(/^ *```[\s\S]*?^ *```$/gm, '```')
    .replace(/^ *::: details[\s\S]*?^ *:::$/gm, ':::')
    .replace(/<Shot\b[^>]*>/g, ':::');
}

function sectionsOf(file: string, page: string): Section[] {
  const sections: Section[] = [];
  let section: Section | null = null;
  let run = 0;
  for (const block of withoutExtras(page).split(/\n\s*\n/)) {
    for (const part of block.split(/^(?=\s*(?:\d+\.\s+)?#{1,6}\s)/m)) {
      const text = part.trim();
      if (text === '') continue;
      const heading = /^(?:\d+\.\s+)?#{1,6}\s+(.*)/.exec(text);
      if (heading !== null) {
        section = { name: `${file}: ${heading[1]!}`, words: 0, paragraphs: 0 };
        sections.push(section);
        run = 0;
        continue;
      }
      if (section === null) throw new Error(`${file} has text before its first heading.`);
      const paragraph = !/^(?:\||:::|```|<\/?[A-Z]|[-*]\s|\d+\.\s)/.test(text);
      run = paragraph ? run + 1 : 0;
      section.paragraphs = Math.max(section.paragraphs, run);
      if (!text.startsWith('|')) section.words += wordsOf(text);
    }
  }
  return sections;
}

const all = readdirSync(GUIDE)
  .filter((file) => file.endsWith('.md'))
  .flatMap((file) => sectionsOf(file, readFileSync(path.join(GUIDE, file), 'utf8')));

const longer = (section: Section): boolean =>
  section.words > MAX_WORDS || section.paragraphs > MAX_PARAGRAPHS;

describe('how a section of a page is measured', () => {
  const measure = (...lines: string[]) =>
    sectionsOf('page.md', ['# Page', '', ...lines].join('\n')).map((s) => [s.words, s.paragraphs]);

  it('counts the words of paragraphs and lists, up to the next heading', () => {
    expect(measure('One two.', '', '- three', '- four', '', '## Next', '', 'Five.')).toEqual([
      [4, 1],
      [1, 1],
    ]);
  });

  it('leaves out tables, Details, code, pictures and where a link goes', () => {
    expect(
      measure(
        'See [the page](/guide/page).',
        '',
        '| a | b |',
        '| - | - |',
        '',
        '::: details More',
        '',
        'Long text.',
        '',
        ':::',
        '',
        '```sh',
        'npm run it',
        '```',
        '',
        '<Shot name="page-one" caption="A caption" />',
      ),
    ).toEqual([[3, 1]]);
  });

  it('starts the paragraphs again after something else', () => {
    expect(measure('A.', '', 'B.', '', '| a |', '', 'C.')).toEqual([[3, 2]]);
    expect(measure('A.', '', 'B.', '', 'C.', '', 'D.')).toEqual([[4, 4]]);
  });

  it('starts a section at a heading inside a numbered step', () => {
    expect(measure('1. ## Step', '', '   Do it.')).toEqual([
      [0, 0],
      [2, 1],
    ]);
  });
});

describe('the pages of the guide', () => {
  it(`have at most ${MAX_WORDS} words and ${MAX_PARAGRAPHS} paragraphs in a row in a section`, () => {
    const found = all
      .filter((section) => longer(section) && !EXCEPTIONS.includes(section.name))
      .map(({ name, words, paragraphs }) => `${name} (${words} words, ${paragraphs} paragraphs)`);
    expect(found).toEqual([]);
  });

  it('need every exception that is listed', () => {
    const long = all.filter(longer).map((section) => section.name);
    expect(EXCEPTIONS.filter((name) => !long.includes(name))).toEqual([]);
  });
});

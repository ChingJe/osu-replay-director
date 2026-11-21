/**
 * The user manual site (`site/`) and the in-app manual refer to each other by topic: `site/help-links.json`
 * says which page, and which heading of it, explains each help topic. These tests check that every
 * topic of the in-app manual has somewhere to go and that every place named exists.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HELP_TOPICS } from '../src/help/topics.ts';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../site');

interface HelpLinks {
  readonly chapters: Readonly<Record<string, string>>;
  readonly topics: Readonly<Record<string, string>>;
}

const links = JSON.parse(readFileSync(path.join(SITE, 'help-links.json'), 'utf8')) as HelpLinks;

/** The heading anchor VitePress makes for `heading` (its markdown plugin's slug rules). */
function slug(heading: string): string {
  return heading
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\p{Cc}/gu, '')
    .replace(/[\s~`!@#$%^&*()\-_+=[\]{}|\;:"'“”‘’<>,.?/]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/^(\d)/, '_$1')
    .toLowerCase();
}

/** The text of a heading line without its Markdown (emphasis, code, links). */
function headingText(line: string): string {
  return line
    .replace(/^#+\s+/, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim();
}

/** The page file of `page` (`guide/library`) and its heading anchors; fails when it has no file. */
function pageAnchors(page: string): Set<string> {
  const text = readFileSync(path.join(SITE, `${page}.md`), 'utf8');
  const anchors = new Set<string>();
  let fenced = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    else if (!fenced && /^#{1,6}\s/.test(line)) anchors.add(slug(headingText(line)));
  }
  return anchors;
}

/** The page and the anchor (or null) of a `page#anchor` link. */
function parse(link: string): { page: string; anchor: string | null } {
  const [page = '', anchor] = link.split('#');
  return { page, anchor: anchor ?? null };
}

/** Where the in-app topic `id` goes: its own link, else its chapter's page. */
function target(id: string, screen: string): string {
  const link = links.topics[id] ?? links.chapters[screen];
  if (link === undefined) throw new Error(`Help topic "${id}" has no page.`);
  return link;
}

describe('help links to the manual site', () => {
  it('names only topics the in-app manual has', () => {
    const ids = new Set(HELP_TOPICS.map((topic) => topic.id));
    const unknown = Object.keys(links.topics).filter((id) => !ids.has(id));
    expect(unknown).toEqual([]);
  });

  it('sends every topic to a page', () => {
    for (const topic of HELP_TOPICS) expect(target(topic.id, topic.screen)).not.toBe('');
  });

  it('points to pages that exist, at headings that exist', () => {
    const everyLink = [...Object.values(links.chapters), ...Object.values(links.topics)];
    for (const link of new Set(everyLink)) {
      const { page, anchor } = parse(link);
      const anchors = pageAnchors(page);
      if (anchor !== null) expect(anchors, `${link}`).toContain(anchor);
    }
  });
});

/**
 * The user manual site (`site/`) and the in-app manual refer to each other by topic: `src/help/manual-topics.json`
 * says which page, and which heading of it, explains each help topic. These tests check that every
 * topic of the in-app manual has somewhere to go and that every place named exists.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { manualPage } from '../src/help/manual-links.ts';
import { HELP_TOPICS } from '../src/help/topics.ts';
import { SETTING_ROWS } from '../src/settings/setting-rows.ts';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(HERE, '../../../site');

interface HelpLinks {
  readonly chapters: Readonly<Record<string, string>>;
  readonly topics: Readonly<Record<string, string>>;
}

const links = JSON.parse(
  readFileSync(path.join(HERE, '../src/help/manual-topics.json'), 'utf8'),
) as HelpLinks;

/** Every place a released version of the app links to. A link never leaves this list. */
const published = JSON.parse(
  readFileSync(path.join(HERE, 'published-manual-links.json'), 'utf8'),
) as readonly string[];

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
    .replace(/^(?:\d+\.\s+)?#+\s+/, '')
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
    else if (!fenced && /^(?:\d+\.\s+)?#{1,6}\s/.test(line)) anchors.add(slug(headingText(line)));
  }
  return anchors;
}

/** The page and the anchor (or null) of a `page#anchor` link. */
function parse(link: string): { page: string; anchor: string | null } {
  const [page = '', anchor] = link.split('#');
  return { page, anchor: anchor ?? null };
}

const everyLink = [...new Set([...Object.values(links.chapters), ...Object.values(links.topics)])];

function expectPlaces(places: readonly string[]): void {
  for (const link of places) {
    const { page, anchor } = parse(link);
    const anchors = pageAnchors(page);
    if (anchor !== null) expect(anchors, link).toContain(anchor);
  }
}

describe('help links to the manual site', () => {
  it('names only topics the in-app manual has', () => {
    const ids = new Set(HELP_TOPICS.map((topic) => topic.id));
    const unknown = Object.keys(links.topics).filter((id) => !ids.has(id));
    expect(unknown).toEqual([]);
  });

  it('names a page for every topic of the Settings chapter', () => {
    // A settings row's "?" must lead to the row's own explanation, not only to its chapter's page.
    const settingsTopics = HELP_TOPICS.filter((topic) => topic.screen === 'settings');
    expect(settingsTopics.length).toBeGreaterThan(0);
    const unlisted = settingsTopics.map((topic) => topic.id).filter((id) => !(id in links.topics));
    expect(unlisted).toEqual([]);
  });

  it('names a page for the help key of every settings row', () => {
    const unlisted = SETTING_ROWS.map((row) => row.help).filter((id) => !(id in links.topics));
    expect([...new Set(unlisted)]).toEqual([]);
  });

  it('sends every topic to a page', () => {
    for (const topic of HELP_TOPICS) expect(manualPage(topic.id, topic.screen)).not.toBe('');
  });

  it('points to pages that exist, at headings that exist', () => {
    expectPlaces(everyLink);
  });
});

describe('the addresses that released versions link to', () => {
  it('still lead to a page and a heading', () => {
    expectPlaces(published);
  });

  it('include every link of this version', () => {
    expect(everyLink.filter((link) => !published.includes(link))).toEqual([]);
  });
});

/** The site's own links of a page: `/page#heading` or `#heading`, as Markdown or HTML writes them. */
function siteLinks(text: string): string[] {
  const written = text.replace(/^ *```[\s\S]*?^ *```$/gm, '').replace(/`[^`\n]*`/g, '');
  return [...written.matchAll(/\]\(([^)\s]+)[^)]*\)|\bhref="([^"]+)"/g)]
    .map((match) => (match[1] ?? match[2])!)
    .filter((link) => !/^[a-z]+:/i.test(link));
}

/** Null when the link leads somewhere. `from` is the page it is on. */
function brokenLink(from: string, link: string): string | null {
  const [target = '', anchor] = link.split('#');
  if (target !== '' && !target.startsWith('/')) return `${from}: ${link} (start it with a slash)`;
  const page = target === '' ? from : target.slice(1) || 'index';
  if (!existsSync(path.join(SITE, `${page}.md`))) return `${from}: ${link} (no such page)`;
  if (anchor !== undefined && !pageAnchors(page).has(anchor)) {
    return `${from}: ${link} (no such heading)`;
  }
  return null;
}

describe('the links between the pages of the site', () => {
  it('lead to pages and headings that exist', () => {
    const pages = ['index'];
    for (const folder of ['guide', 'reference']) {
      for (const file of readdirSync(path.join(SITE, folder))) {
        if (file.endsWith('.md')) pages.push(`${folder}/${file.slice(0, -'.md'.length)}`);
      }
    }
    const found = pages.flatMap((page) =>
      siteLinks(readFileSync(path.join(SITE, `${page}.md`), 'utf8')).map((link) => ({
        page,
        link,
      })),
    );
    expect(found.length).toBeGreaterThan(0);
    expect(
      links.map(({ page, link }) => brokenLink(page, link)).filter((it) => it !== null),
    ).toEqual([]);
  });
});

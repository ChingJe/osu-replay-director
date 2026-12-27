/** The markdown the manual adds: `::: steps` and tables that scroll sideways. */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMarkdownRenderer } from 'vitepress';
import { beforeAll, describe, expect, it } from 'vitest';
import { manualMarkdown } from '../../site/.vitepress/markdown.ts';

const SITE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site');

describe('the markdown of the manual', () => {
  let render: (source: string) => Promise<string>;

  beforeAll(async () => {
    const renderer = await createMarkdownRenderer(SITE, { config: manualMarkdown });
    render = async (source) => renderer.renderAsync(source);
  }, 60_000);

  it('puts `::: steps` around its list, also with folded parts inside a step', async () => {
    const html = await render(
      [
        '::: steps',
        '1. First',
        '',
        '   ::: details More',
        '   Inside',
        '   :::',
        '',
        '2. Second',
        ':::',
        '',
        'After',
      ].join('\n'),
    );
    const [steps, after] = html.split('<p>After</p>');
    expect(after).toBeDefined();
    expect(steps).toMatch(/^<div class="steps">\s*<ol>/);
    expect(steps).toContain('<details');
    expect(steps!.indexOf('Second')).toBeGreaterThan(steps!.indexOf('</details>'));
    expect(steps).toMatch(/<\/ol>\s*<\/div>\s*$/);
    expect(html).not.toContain(':::');
  });

  it('wraps a table so that it can scroll sideways', async () => {
    const html = await render('| a |\n| - |\n| b |');
    expect(html).toMatch(/<div class="table-wrap"><table[^>]*>/);
    expect(html).toMatch(/<\/table>\s*<\/div>/);
  });
});

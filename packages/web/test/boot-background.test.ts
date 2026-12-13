import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isWindowBackground } from '@ord/core';
import { reportBackground } from '../src/boot-background.ts';
import type { BackgroundRoot } from '../src/boot-background.ts';

/** A root whose `--color-bg` can be changed, as a theme change does. */
function fakeRoot(initial: string) {
  let color = initial;
  const root: BackgroundRoot = { property: (name) => (name === '--color-bg' ? color : '') };
  return {
    root,
    set: (next: string) => {
      color = next;
    },
  };
}

describe('reportBackground', () => {
  it('sends the colour of the theme, trimmed', () => {
    const sent: string[] = [];
    // Colours are told apart from one test to the next by being different (the last one sent is kept).
    reportBackground(fakeRoot(' #101010 ').root, async (color) => void sent.push(color));
    expect(sent).toEqual(['#101010']);
  });

  it('sends again only when the colour changed', () => {
    const sent: string[] = [];
    const { root, set } = fakeRoot('#202020');
    const send = async (color: string) => void sent.push(color);
    reportBackground(root, send);
    reportBackground(root, send);
    set('#202020');
    reportBackground(root, send);
    set('#202021');
    reportBackground(root, send);
    set('#202020');
    reportBackground(root, send);
    expect(sent).toEqual(['#202020', '#202021', '#202020']);
  });

  it('sends nothing for a value that is not #rrggbb', () => {
    const sent: string[] = [];
    const send = async (color: string) => void sent.push(color);
    for (const value of ['', 'red', 'rgb(1, 2, 3)', '#abc', '#12345g', 'var(--x)']) {
      reportBackground(fakeRoot(value).root, send);
    }
    expect(sent).toEqual([]);
  });

  it('sends the colour again next time when sending failed', async () => {
    const sent: string[] = [];
    const { root } = fakeRoot('#303030');
    reportBackground(root, () => Promise.reject(new Error('the main process is not ready')));
    // The failure is noted on the next turn of the event loop.
    await Promise.resolve();
    await Promise.resolve();
    reportBackground(root, async (color) => void sent.push(color));
    expect(sent).toEqual(['#303030']);
  });
});

describe('the themes', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/ui/themes.css', import.meta.url)), 'utf8');

  it('each give --color-bg as #rrggbb in both modes, which the window can be set to and the main process keeps', () => {
    const colors = [...css.matchAll(/--color-bg:\s*light-dark\(\s*([^,]+),\s*([^)]+)\);/g)].flatMap(
      (match) => [(match[1] ?? '').trim(), (match[2] ?? '').trim()],
    );
    // Three themes, two modes each.
    expect(colors).toHaveLength(6);
    for (const color of colors) expect(isWindowBackground(color), color).toBe(true);
  });
});

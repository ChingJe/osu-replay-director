import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isWindowBackground } from '@ord/core';
import { reportBackground, toHex } from '../src/boot-background.ts';
import type { BackgroundRoot } from '../src/boot-background.ts';

/** A root whose `--color-bg` and `--color-text-3` can be changed, as a theme or mode change does. */
function fakeRoot(initial: string, initialText = '') {
  let color = initial;
  let text = initialText;
  const root: BackgroundRoot = {
    property: (name) => (name === '--color-bg' ? color : name === '--color-text-3' ? text : ''),
  };
  return {
    root,
    set: (next: string, nextText = text) => {
      color = next;
      text = nextText;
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

  it('sends the colour of the text with it, and again when only the text changed', () => {
    const sent: [string, string | undefined][] = [];
    const send = async (color: string, text?: string) => void sent.push([color, text]);
    const { root, set } = fakeRoot('#404040', '#93939d');
    reportBackground(root, send);
    // The same page colours: nothing again. A light mode with its own text: sent.
    reportBackground(root, send);
    set('#efeff1', '#5a5a63');
    reportBackground(root, send);
    set('#efeff1', '#5A5A64');
    reportBackground(root, send);
    // A text that is not #rrggbb is left out.
    set('#efeff1', 'var(--x)');
    reportBackground(root, send);
    expect(sent).toEqual([
      ['#404040', '#93939d'],
      ['#efeff1', '#5a5a63'],
      ['#efeff1', '#5a5a64'],
      ['#efeff1', undefined],
    ]);
  });

  it('reads the computed colour of a token as #rrggbb', () => {
    expect(toHex('rgb(239, 239, 241)')).toBe('#efeff1');
    expect(toHex(' rgb(0, 5, 255) ')).toBe('#0005ff');
    // Anything else is handed back, so that it is not sent.
    expect(toHex('rgba(1, 2, 3, 0.5)')).toBe('rgba(1, 2, 3, 0.5)');
    expect(toHex('')).toBe('');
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

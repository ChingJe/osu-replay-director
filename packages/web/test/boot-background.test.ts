import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isWindowBackground } from '@ord/core';
import { reportBackground, toHex } from '../src/boot-background.ts';
import type { BackgroundRoot, WindowBackgroundRequest } from '../src/boot-background.ts';

/** What the page shows in a scheme: its background and the quiet text on it. */
interface Colours {
  bg: string;
  text: string;
}

/** A root whose `--color-bg` and `--color-text-3` can be changed, in each scheme, as a theme change does. */
function fakeRoot(dark: Colours | string, light?: Colours) {
  const colours = {
    dark: typeof dark === 'string' ? { bg: dark, text: '#93939d' } : dark,
    light: light ?? { bg: '#efeff1', text: '#5a5a63' },
  };
  const root: BackgroundRoot = {
    property: (name, scheme) =>
      name === '--color-bg'
        ? colours[scheme].bg
        : name === '--color-text-3'
          ? colours[scheme].text
          : '',
  };
  return { root, colours };
}

const collect = (sent: WindowBackgroundRequest[]) => async (request: WindowBackgroundRequest) =>
  void sent.push(request);

describe('reportBackground', () => {
  it('sends the colour of the theme, trimmed', () => {
    const sent: WindowBackgroundRequest[] = [];
    // Colours are told apart from one test to the next by being different (the last one sent is kept).
    reportBackground(fakeRoot(' #101010 ').root, 'dark', false, collect(sent));
    expect(sent).toEqual([{ color: '#101010' }]);
  });

  it('sends again only when the look changed', () => {
    const sent: WindowBackgroundRequest[] = [];
    const { root, colours } = fakeRoot('#202020');
    reportBackground(root, 'dark', false, collect(sent));
    reportBackground(root, 'dark', false, collect(sent));
    colours.dark.bg = '#202021';
    reportBackground(root, 'dark', false, collect(sent));
    colours.dark.bg = '#202020';
    reportBackground(root, 'dark', false, collect(sent));
    expect(sent).toEqual([{ color: '#202020' }, { color: '#202021' }, { color: '#202020' }]);
  });

  it('keeps the text colour of a light page only: a dark page keeps the loading page grey, in every theme', () => {
    const sent: WindowBackgroundRequest[] = [];
    // Even a dark theme whose quiet text is not the default sends none.
    const { root, colours } = fakeRoot({ bg: '#404040', text: '#8f8fa0' });
    reportBackground(root, 'dark', false, collect(sent));
    reportBackground(root, 'light', false, collect(sent));
    colours.light.text = '#5A5A64';
    reportBackground(root, 'light', false, collect(sent));
    // A text that is not #rrggbb is left out.
    colours.light.text = 'var(--x)';
    reportBackground(root, 'light', false, collect(sent));
    expect(sent).toEqual([
      { color: '#404040' },
      { color: '#efeff1', text: '#5a5a63' },
      { color: '#efeff1', text: '#5a5a64' },
      { color: '#efeff1' },
    ]);
  });

  it('gives both looks under the System mode, the shown one on top, and only then', () => {
    const sent: WindowBackgroundRequest[] = [];
    const { root } = fakeRoot(
      { bg: '#505050', text: '#8f8fa0' },
      { bg: '#e0e0e2', text: '#5a5a63' },
    );
    reportBackground(root, 'light', true, collect(sent));
    reportBackground(root, 'dark', true, collect(sent));
    // Back to a fixed mode: the pair is gone, so that the file does not keep it.
    reportBackground(root, 'dark', false, collect(sent));
    const both = {
      dark: { color: '#505050' },
      light: { color: '#e0e0e2', text: '#5a5a63' },
    };
    expect(sent).toEqual([
      { color: '#e0e0e2', text: '#5a5a63', system: both },
      { color: '#505050', system: both },
      { color: '#505050' },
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
    const sent: WindowBackgroundRequest[] = [];
    for (const value of ['', 'red', 'rgb(1, 2, 3)', '#abc', '#12345g', 'var(--x)']) {
      reportBackground(fakeRoot(value).root, 'dark', false, collect(sent));
    }
    expect(sent).toEqual([]);
  });

  it('sends the colour again next time when sending failed', async () => {
    const sent: WindowBackgroundRequest[] = [];
    const { root } = fakeRoot('#303030');
    reportBackground(root, 'dark', false, () =>
      Promise.reject(new Error('the main process is not ready')),
    );
    // The failure is noted on the next turn of the event loop.
    await Promise.resolve();
    await Promise.resolve();
    reportBackground(root, 'dark', false, collect(sent));
    expect(sent).toEqual([{ color: '#303030' }]);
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

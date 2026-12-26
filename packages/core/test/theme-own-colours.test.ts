// The dark inks and light inks that some looks draw with are colours of the clip's theme: a change
// of the theme's surface or text reaches them.
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { FACTS } from '../src/style-folders/thumbnail-states.ts';
import type { LookId } from '../src/theme/looks.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { cardFrame, placed } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { frameIn } from './set-pack-states.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const SURFACE = '#7a1fa2';
const TEXT = '#0b2a8a';

const manifestOf = (name: string) =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === `builtin:${name}`)!.manifest;

const changed = (look: LookId, colours: Partial<ComponentTheme['colours']>): ComponentTheme => {
  const theme = BUILTIN_THEMES[themeIdOfLook(look)];
  return { ...theme, colours: { ...theme.colours, ...colours } };
};

/** The colours the nodes of `frame` are filled, stroked, written or edged with, as `#rrggbb`. */
function coloursOf(frame: readonly FrameNode[]): Set<string> {
  const found = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    const { r, g, b, a } = value as Record<string, unknown>;
    if (typeof r === 'number' && typeof a === 'number' && a > 0) {
      const hex = [r, g, b].map((part) =>
        Math.round(part as number)
          .toString(16)
          .padStart(2, '0'),
      );
      found.add(`#${hex.join('')}`);
      return;
    }
    for (const inner of Object.values(value)) add(inner);
  };
  for (const { node } of placed(frame)) {
    if (node.type !== 'group') add(node);
  }
  return found;
}

const hudColours = (name: string, theme: ComponentTheme) =>
  coloursOf(frameIn(manifestOf(name), { name: 'inks' }, theme));

function cardColours(name: string, theme: ComponentTheme): Set<string> {
  const manifest = manifestOf(name);
  const state = statesOf(manifest)[0]!;
  const fonts = fontMeasurer(theme.fonts);
  return coloursOf(
    cardFrame(
      manifest,
      state.data,
      state.options,
      timeOf(state, manifest),
      theme,
      fonts,
      null,
      [],
      { 'scene.finalTag': true },
    ),
  );
}

describe('the dark ink of Visor', () => {
  const own = BUILTIN_THEMES.visor.colours.surface;

  it.each([
    'accuracy.visor',
    'health.visor',
    'health.visor-vertical',
    'strainGraph.visor-vertical',
  ])('is the surface of the theme (%s)', (name) => {
    expect(hudColours(name, BUILTIN_THEMES.visor)).toContain(own);
    const colours = hudColours(name, changed('visor', { surface: SURFACE }));
    expect(colours).toContain(SURFACE);
    expect(colours).not.toContain(own);
  });

  it.each(['results.visor', 'results.visor-vertical'])('is so on a card too (%s)', (name) => {
    const colours = cardColours(name, changed('visor', { surface: SURFACE }));
    expect(colours).toContain(SURFACE);
    expect(colours).not.toContain(own);
  });
});

it('frames the pictures of the Block cards with the surface of the theme', () => {
  const own = BUILTIN_THEMES.block.colours.surface;
  for (const name of ['playerCard.block', 'results.block']) {
    const colours = cardColours(name, changed('block', { surface: SURFACE }));
    expect(colours, name).toContain(SURFACE);
    expect(colours, name).not.toContain(own);
  }
});

describe('the inks of Riso', () => {
  const inked = changed('riso', { surface: SURFACE, text: TEXT });
  const textsOf = (name: string, match: RegExp) => {
    const state = {
      name: 'mods',
      values: {
        'play.hasModIcons': true,
        'play.modList': [{ acronym: 'HD' }, { acronym: 'DT' }],
        rate: 1.3,
        'rate.normal': 1.5,
      },
    };
    return placed(frameIn(manifestOf(name), state, inked)).flatMap(({ node }) =>
      node.type === 'text' && match.test(node.id ?? '') && node.text !== '' ? [node] : [],
    );
  };

  it('are the text of the theme on the speed and on the badges of the mods', () => {
    for (const match of [/-badge-text/u, /^speed-text/u]) {
      const written = textsOf('mods.riso', match);
      expect(written, match.source).not.toEqual([]);
      const inks = written.map(({ plate: _, ...node }) => node);
      expect(coloursOf(inks), match.source).toEqual(new Set([TEXT]));
    }
  });

  it('is the surface of the theme for the letter that stands in for a picture', () => {
    const colours = hudColours('playerInfo.riso', changed('riso', { surface: SURFACE }));
    expect(colours).toContain(SURFACE);
    expect(colours).not.toContain(BUILTIN_THEMES['riso-2'].colours.surface);
  });
});

it.each(['hitError.visor', 'hitError.visor-histogram', 'judgements.visor-vertical'])(
  'darkens the names of the judgements of %s only where the surface of Visor is light',
  (name) => {
    const { ok } = BUILTIN_THEMES.visor.colours.judgement;
    const names = (colours: Partial<ComponentTheme['colours']>) =>
      coloursOf(
        placed(frameIn(manifestOf(name), { name: 'inks' }, changed('visor', colours)))
          .map(({ node }) => node)
          .flatMap((node) => (node.type === 'text' && node.id === 'ok-label' ? [node] : []))
          // The ring is left out: it is the surface, not the letters.
          .map(({ outline: _, ...node }) => node),
      );
    // The ring round the letters is the surface, so the text's colour does not decide.
    expect(names({ text: '#101418' })).toEqual(new Set([ok]));
    expect(names({ surface: '#f2efe8' })).not.toContain(ok);
  },
);

it('writes the misses of the Hairline thumbnail in the accent', () => {
  const facts = {
    ...FACTS,
    values: { ...FACTS.values, misses: '3' },
    status: { ...FACTS.status, misses: 3 },
  };
  const colours = coloursOf(thumbnailFrame(THUMBNAIL_BY_LOOK.hairline, {}, facts));
  expect(colours).toContain('#7cc4ff');
  expect(colours).not.toContain(BUILTIN_THEMES.hairline.accent);
});

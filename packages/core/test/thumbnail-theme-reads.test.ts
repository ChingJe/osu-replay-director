/**
 * What the five sets' thumbnails read of their theme: the text, muted and surface colours and the
 * display, body and numbers fonts, each node of the frame by the item it is drawn from. The
 * table is what changes in the frame (by the id of its node) when one item of the set's own
 * theme is changed, in a state with a picture and a result; the muted colour is read by Hairline
 * alone. The avatar's initial is drawn in the font of the avatar, whatever the theme's fonts.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { ComponentTheme, FontRole } from '../src/theme/theme.ts';
import { THUMBNAIL_BY_LOOK } from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import { outline } from './set-pack-outline.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

const MANIFESTS = THUMBNAIL_BY_LOOK;
type SetName = keyof typeof MANIFESTS;
type ThemeItem = 'text' | 'muted' | 'surface' | 'display' | 'body' | 'numbers';

const STATE = thumbnailStates().find((state) => state.name.startsWith('project, '))!;

/** The frame of `set` in `theme`, one line for each node, by the node's id. */
function linesOf(
  set: SetName,
  theme: ComponentTheme,
  images: { avatar?: boolean; background?: boolean } = STATE.images ?? {},
): Map<string, string> {
  const frame = thumbnailFrame(MANIFESTS[set], {}, STATE.facts, images, {}, undefined, null, theme);
  return new Map(
    outline(frame)
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line): [string, string] => [line.trim().split(' ')[0]!, line]),
  );
}

/** `theme` with `item` changed to a value it does not have. */
function changed(theme: ComponentTheme, item: ThemeItem): ComponentTheme {
  if (item === 'text' || item === 'muted' || item === 'surface') {
    return { ...theme, colours: { ...theme.colours, [item]: '#010203' } };
  }
  return { ...theme, fonts: { ...theme.fonts, [item]: 'newsreader' } };
}

/** The ids of the nodes that are drawn differently when `item` of `set`'s own theme is changed. */
function nodesChangedBy(set: SetName, item: ThemeItem): string[] {
  const own = BUILTIN_THEMES[themeIdOfLook(set)];
  const before = linesOf(set, own);
  return [...linesOf(set, changed(own, item))]
    .filter(([id, line]) => before.get(id) !== line)
    .map(([id]) => id);
}

const CHANGED: Readonly<Record<SetName, Readonly<Record<ThemeItem, readonly string[]>>>> = {
  arc: {
    text: ['text#pp-text', 'text#title', 'rect#country-plate', 'text#name', 'text#caption-plain'],
    muted: [],
    surface: [
      'polygon#stars-plate',
      'rect#combo-plate',
      'rect#diff-plate',
      'rect#bpm-plate',
      'text#country-text',
      'rect#name-plate',
      'text#mod-text',
    ],
    display: ['text#title', 'text#name'],
    body: [
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#country-text',
      'text#mod-text',
      'group#caption',
      'group#caption-parts',
      'group#caption-part',
      'rect#caption-space',
      'text#caption-plain',
      'text#caption-accent',
    ],
    numbers: [
      'group#result',
      'rect#result-rule',
      'text#result-text',
      'text#stars-value',
      'group#pp',
      'rect#pp-rule',
      'text#pp-text',
      'text#grade',
      'text#acc',
      'group#rank',
      'rect#rank-rule',
      'text#rank-text',
    ],
  },
  block: {
    text: [
      'text#stars-value',
      'text#pp-text',
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#title',
      'rect#grade-plate',
      'text#acc',
      'text#name',
      'rect#mod-plate',
      'text#caption-plain',
    ],
    muted: [],
    surface: [
      'text#result-text',
      'polygon#stars-chevron-1',
      'polygon#stars-chevron-2',
      'rect#pp-plate',
      'rect#rule',
      'rect#combo-plate',
      'rect#diff-plate',
      'rect#bpm-plate',
      'text#grade',
      'text#rank-text',
      'rect#avatar-ring',
      'text#country-text',
      'rect#name-plate',
      'text#mod-text',
    ],
    display: ['text#title', 'text#name'],
    body: [
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#country-text',
      'text#mod-text',
      'group#caption',
      'group#caption-parts',
      'group#caption-part',
      'rect#caption-space',
      'text#caption-plain',
      'text#caption-accent',
    ],
    numbers: [
      'group#result',
      'rect#result-plate',
      'rect#result-rule',
      'text#result-text',
      'text#stars-value',
      'group#pp',
      'rect#pp-plate',
      'rect#pp-rule',
      'text#pp-text',
      'text#grade',
      'text#acc',
      'group#rank',
      'rect#rank-plate',
      'rect#rank-rule',
      'text#rank-text',
    ],
  },
  hairline: {
    text: [
      'text#result-text',
      'text#stars-value',
      'text#pp-text',
      'rect#rule',
      'rect#combo-plate',
      'text#combo-text',
      'rect#diff-plate',
      'text#diff-text',
      'rect#bpm-plate',
      'text#bpm-text',
      'text#title',
      'text#grade',
      'text#acc',
      'text#country-text',
      'text#name',
      'rect#mod-plate',
      'text#mod-text',
      'text#caption-plain',
    ],
    muted: ['text#stars-word'],
    surface: ['rect#combo-plate', 'rect#diff-plate', 'rect#bpm-plate'],
    display: [],
    body: [
      'text#stars-word',
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#country-text',
      'text#mod-text',
      'group#caption',
      'group#caption-part',
      'rect#caption-space',
      'text#caption-plain',
    ],
    numbers: [
      'group#result',
      'rect#result-rule',
      'text#result-text',
      'text#stars-value',
      'group#pp',
      'rect#pp-rule',
      'text#pp-text',
      'text#grade',
      'text#acc',
      'group#rank',
      'rect#rank-rule',
      'text#rank-text',
    ],
  },
  arcade: {
    text: [
      'text#pp-text',
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#title',
      'text#acc',
      'text#name',
      'text#caption-plain',
    ],
    muted: [],
    surface: [
      'polygon#stars-plate',
      'polygon#combo-left',
      'rect#combo-plate',
      'polygon#combo-right',
      'polygon#diff-left',
      'rect#diff-plate',
      'polygon#diff-right',
      'polygon#bpm-left',
      'rect#bpm-plate',
      'polygon#bpm-right',
      'rect#country-plate',
      'polygon#name-plate',
      'text#mod-text',
    ],
    display: ['text#title', 'text#name'],
    body: [
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#country-text',
      'text#mod-text',
      'group#caption',
      'group#caption-parts',
      'group#caption-part',
      'rect#caption-space',
      'text#caption-plain',
      'text#caption-accent',
    ],
    numbers: [
      'group#result',
      'rect#result-rule',
      'text#result-text',
      'text#stars-value',
      'group#pp',
      'rect#pp-rule',
      'text#pp-text',
      'text#grade',
      'text#acc',
      'group#rank',
      'rect#rank-rule',
      'text#rank-text',
    ],
  },
  riso: {
    text: [
      'polygon#stars-star',
      'text#pp-text',
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#name',
      'text#mod-text',
    ],
    muted: [],
    surface: [
      'text#stars-value',
      'rect#combo-plate',
      'rect#diff-plate',
      'rect#bpm-plate',
      'text#title',
      'text#acc',
      'rect#avatar-frame',
      'text#country-text',
      'rect#name-plate',
      'text#caption-plain',
    ],
    display: ['text#title'],
    body: [
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#country-text',
      'text#name',
      'text#mod-text',
      'group#caption',
      'group#caption-parts',
      'group#caption-part',
      'rect#caption-space',
      'text#caption-plain',
      'text#caption-accent',
    ],
    numbers: [
      'group#result',
      'rect#result-rule',
      'text#result-text',
      'text#stars-value',
      'group#pp',
      'rect#pp-rule',
      'text#pp-text-ink',
      'text#pp-text',
      'text#grade-ink',
      'text#grade',
      'text#acc',
      'group#rank',
      'rect#rank-rule',
      'text#rank-text',
    ],
  },
  visor: {
    text: [
      'text#result-text',
      'text#stars-value',
      'text#pp-text',
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#title',
      'text#grade',
      'text#acc',
      'text#country-text',
      'text#name',
      'text#caption-plain',
    ],
    muted: ['text#stars-word'],
    surface: [
      'rect#combo-plate',
      'rect#diff-plate',
      'rect#bpm-plate',
      'rect#country-plate',
      'rect#name-plate',
      'rect#mod-plate',
    ],
    display: [
      'text#title',
      'text#name',
      'group#caption',
      'group#caption-parts',
      'text#caption-accent',
    ],
    body: [
      'group#stars-word-tag',
      'text#stars-word',
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#country-text',
      'text#mod-text',
      'group#caption',
      'group#caption-parts',
      'group#caption-part',
      'rect#caption-space',
      'text#caption-plain',
    ],
    numbers: [
      'group#result',
      'rect#result-rule',
      'text#result-text',
      'text#stars-value',
      'group#pp',
      'rect#pp-rule',
      'text#pp-text',
      'text#grade',
      'text#acc',
      'group#rank',
      'rect#rank-rule',
      'text#rank-text',
    ],
  },
  facet: {
    text: [
      'text#stars-value',
      'text#pp-text',
      'text#pp-unit',
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#title',
      'text#acc',
      'text#name',
      'text#caption-plain',
    ],
    muted: [],
    surface: [
      'polygon#stars-inner',
      'polygon#combo-left',
      'rect#combo-fill',
      'polygon#combo-right',
      'polygon#diff-left',
      'rect#diff-fill',
      'polygon#diff-right',
      'polygon#bpm-left',
      'rect#bpm-fill',
      'polygon#bpm-right',
      'polygon#grade-plate',
      'polygon#avatar-ring',
      'text#country-text',
      'polygon#name-plate',
      'text#mod-text',
    ],
    display: ['text#title', 'text#name'],
    body: [
      'text#combo-text',
      'text#diff-text',
      'text#bpm-text',
      'text#country-text',
      'text#mod-text',
      'group#caption',
      'group#caption-parts',
      'group#caption-part',
      'rect#caption-space',
      'text#caption-plain',
      'text#caption-accent',
    ],
    numbers: [
      'group#result',
      'rect#result-rule',
      'text#result-text',
      'text#stars-value',
      'group#pp',
      'rect#pp-rule',
      'text#pp-text',
      'text#pp-unit',
      'text#grade',
      'text#acc',
      'group#rank',
      'rect#rank-rule',
      'text#rank-text',
    ],
  },
};

describe('the sets’ thumbnails read the text, muted and surface colours and the three fonts of their theme', () => {
  for (const set of Object.keys(CHANGED) as SetName[]) {
    for (const item of Object.keys(CHANGED[set]) as ThemeItem[]) {
      it(`${set}: ${item} changes exactly these nodes`, () => {
        expect(nodesChangedBy(set, item)).toEqual(CHANGED[set][item]);
      });
    }
  }

  it('read the muted colour in Hairline and Visor alone', () => {
    const readers = (Object.keys(MANIFESTS) as SetName[]).filter(
      (set) => nodesChangedBy(set, 'muted').length > 0,
    );
    expect(readers).toEqual(['hairline', 'visor']);
  });

  it('draw the avatar initial in the avatar’s own font, whatever fonts the theme has', () => {
    const roles: FontRole[] = ['display', 'body', 'numbers'];
    for (const set of Object.keys(MANIFESTS) as SetName[]) {
      const own = BUILTIN_THEMES[themeIdOfLook(set)];
      const initial = (fonts: ComponentTheme['fonts']) =>
        linesOf(set, { ...own, fonts }, { avatar: false, background: true }).get(
          'text#avatar-initial',
        );
      const before = initial(own.fonts);
      expect(before, set).toBeDefined();
      for (const font of ['inter', 'newsreader', 'outfit'] as const) {
        const fonts = Object.fromEntries(roles.map((role) => [role, font])) as typeof own.fonts;
        expect(initial(fonts), `${set} ${font}`).toBe(before);
      }
    }
  });

  it('draw every node with the theme’s colours: a theme of other colours draws none of the old ones', () => {
    for (const set of Object.keys(MANIFESTS) as SetName[]) {
      const own = BUILTIN_THEMES[themeIdOfLook(set)];
      const others = {
        ...own,
        colours: { ...own.colours, text: '#010203', surface: '#040506' },
      };
      const frame = [...linesOf(set, others).values()].join('\n');
      expect(frame, set).toContain('#010203');
      expect(frame, set).toContain('#040506');
    }
  });
});

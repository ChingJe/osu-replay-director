// The outline rows for styles that draw edges under thin lines: what they show where a style has no
// letters, what is stored, and when the theme's surface colour is one the clip is drawn from.
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, BUILTIN_STYLES, BUILTIN_THEMES, withBuiltinTheme } from '@ord/core';
import { letterFactsOfClip, themeItemsUsedByAny } from '@ord/core/edit';
import type { ElementClip } from '@ord/core/edit';
import { element, timeline, videoTrack } from '../../core/test/edit-fixtures.ts';
import { clipOf, ok } from '../../core/test/edit-ops-fixtures.ts';
import { frameIn } from '../../core/test/set-pack-states.ts';
import type { LookId } from '../../core/src/theme/looks.ts';
import { isEdge } from '../../core/src/style-packs/run/theme-outline.ts';
import type { FrameNode } from '../../core/src/style-packs/run/frame-types.ts';
import { themeRows } from '../src/studio/panel/theme-model.ts';
import { themeIdOfLook } from '../../core/src/theme/looks.ts';

/** The styles that draw edges under their lines by themselves and no letters. */
const LINES_ALONE = [
  ['health', 'visor', 'health.visor'],
  ['health', 'visor', 'health.visor-vertical'],
  ['health', 'hairline', 'health.hairline-vertical'],
  ['strainGraph', 'hairline', 'strainGraph.hairline-vertical'],
  ['strainGraph', 'visor', 'strainGraph.visor-vertical'],
] as const;

const clipFor = (type: ElementClip['type'], look: LookId, name: string): ElementClip =>
  element('a', type, 0, 1000, {
    styleId: `builtin:${name}`,
    theme: withBuiltinTheme(themeIdOfLook(look)),
  });

const rowsOf = (clip: ElementClip) =>
  themeRows({
    themes: [clip.theme],
    used: themeItemsUsedByAny([clip], BUILTIN_STYLES, 'horizontal'),
    letters: [letterFactsOfClip(clip, BUILTIN_STYLES, 'horizontal')],
    owner: 'clips',
  });

const edgesIn = (nodes: readonly FrameNode[]): number =>
  nodes.reduce(
    (count, node) =>
      count + (node.type === 'group' ? edgesIn(node.children) : Number(isEdge(node))),
    0,
  );

const edgesOf = ({ styleId, theme }: ElementClip): number => {
  const { manifest } = BUILTIN_PACKS.find((pack) => pack.manifest.id === styleId)!;
  return edgesIn(frameIn(manifest, { name: 'lines' }, theme));
};

describe.each(LINES_ALONE)('the outline rows of %s of %s (%s)', (type, look, name) => {
  const clip = clipFor(type, look, name);
  const start = timeline({ video: [videoTrack('t', [clip])] });
  const widened = (from: typeof start, value: number) =>
    ok(from, { op: 'setThemeItem', clips: ['a'], item: 'textOutline', value }).timeline;
  const after = (from: typeof start) => clipOf(from, 'a') as ElementClip;

  it('show a width, so that 0 can be typed, and the colour of the edges to change', () => {
    const rows = rowsOf(clip);
    expect(rows.get('textOutline')).toMatchObject({ value: 0.02, used: true, own: false });
    const ink = look === 'visor' ? BUILTIN_THEMES.visor.colours.surface : '#000000';
    expect(rows.get('textOutlineColour')).toMatchObject({ value: ink, used: true });
  });

  it('store nothing for the width shown, and 0, which takes the edges away', () => {
    expect(after(widened(start, 0.02)).theme).toEqual(clip.theme);
    expect(edgesOf(clip)).toBeGreaterThan(0);
    const off = widened(start, 0);
    expect(after(off).theme.text.outline).toBe(0);
    expect(edgesOf(after(off))).toBe(0);
    expect(after(widened(off, 0.02)).theme).toEqual(clip.theme);
  });
});

describe('the outline colour of a style without letters', () => {
  const inkOf = (clip: ElementClip) => rowsOf(clip).get('textOutlineColour')?.value;

  it('is that of the edges where the theme’s surface is another colour', () => {
    const clip = clipFor('health', 'hairline', 'health.hairline-vertical');
    const theme = withBuiltinTheme('classic');
    expect(theme.colours.surface).not.toBe('#000000');
    expect(inkOf({ ...clip, theme })).toBe('#000000');
  });

  it('follows a changed Theme surface where the edges are drawn in it', () => {
    const clip = clipFor('health', 'visor', 'health.visor');
    const { colours } = clip.theme;
    expect(inkOf(clip)).toBe(colours.surface);
    const theme = { ...clip.theme, colours: { ...colours, surface: '#123456' } };
    expect(inkOf({ ...clip, theme })).toBe('#123456');
  });
});

describe('the outline rows of a style with letters, or whose lines have edges only with a width', () => {
  it('show the width of the letters, or 0', () => {
    const titled = clipFor('strainGraph', 'visor', 'strainGraph.visor-vertical');
    const words = { ...titled, options: { title: true } };
    expect(rowsOf(words).get('textOutline')?.value).toBeGreaterThan(0.02);
    const plain = clipFor('health', 'hairline', 'health.hairline');
    expect(rowsOf(plain).get('textOutline')?.value).toBe(0);
  });

  it.each([
    ['hairline', 'health.hairline'],
    ['visor', 'health.visor'],
  ] as const)('use the surface colour of %s once a width is set (%s)', (look, name) => {
    const clip = clipFor('health', look, name);
    const text = { ...clip.theme.text, outline: 0.06 };
    expect(rowsOf({ ...clip, theme: { ...clip.theme, text } }).get('surface')?.used).toBe(true);
  });
});

/** The style picker for the two shapes of video: it lists the styles the project's shape takes. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks } from '@ord/core';
import type { FrameShape, StyleDefinition } from '@ord/core';
import { stylePicker } from '../src/studio/panel/style-section.ts';
import type { StyleSectionInput } from '../src/studio/panel/style-section.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const [PLAIN, OTHER] = ['classic', 'arc'].map((look) =>
  BUILTIN_STYLES.get(`builtin:combo.${look}`)!,
) as [StyleDefinition, StyleDefinition];
const pack = (id: string, type: StyleDefinition['type'], orientation?: 'vertical') => ({
  ...PLAIN,
  id,
  type,
  name: id,
  pack: OTHER.pack ?? ({ fonts: [] } as unknown as NonNullable<StyleDefinition['pack']>),
  ...(orientation === undefined ? {} : { orientation }),
});
const builtin = ({ pack: _pack, ...style }: StyleDefinition): StyleDefinition => style;

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

/** What the picker shows, in order: the tiles, each by its style's id, and the packs' heading. */
function shown(
  shape: FrameShape,
  styles: readonly StyleDefinition[],
  {
    open = true,
    type = 'combo',
    styleId = null,
  }: { open?: boolean; type?: string; styleId?: string | null } = {},
): string[] {
  const project = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  const state = newState(
    shape === 'vertical' ? { ...project, timeline: { shape, ...project.timeline } } : project,
  );
  const picker = stylePicker({
    state,
    type,
    describeType: (name: string) => name,
    styleId,
    options: {},
    styles,
    folds: { isOpen: () => open, setOpen: () => {} },
  } as unknown as StyleSectionInput) as unknown as FakeElement;
  expect(
    allOf(picker, '[data-studio="styles-vertical"], [data-studio="styles-horizontal"]'),
  ).toEqual([]);
  return allOf(picker, '[data-studio], [data-style]').flatMap((node) => {
    const style = node.getAttribute('data-style');
    if (style !== null) return [style];
    return node.getAttribute('data-studio') === 'fold-style-packs' ? ['## packs'] : [];
  });
}

describe('the style picker', () => {
  const wide = builtin(PLAIN);
  const widePack = pack('test:combo.wide', 'combo');
  const tallPack = pack('test:combo.tall', 'combo', 'vertical');
  const secondTall = pack('test:combo.taller', 'combo', 'vertical');

  it('leaves the vertical styles out of a horizontal project', () => {
    expect(shown('horizontal', [wide, widePack, tallPack])).toEqual([
      wide.id,
      '## packs',
      widePack.id,
    ]);
  });

  it('lists the vertical styles alone in a vertical project, of a kind every look draws', () => {
    expect(shown('vertical', [wide, widePack, tallPack, secondTall])).toEqual([
      '## packs',
      tallPack.id,
      secondTall.id,
    ]);
  });

  it('lists a horizontal style in a vertical project, of a look without a vertical drawing', () => {
    const health = BUILTIN_STYLES.stylesOf('health').map(builtin);
    const installed = pack('test:health.wide', 'health');
    const ids = health.map(({ id }) => id);
    const redrawn = ids.filter((id) => ids.includes(`${id}-vertical`));
    expect(redrawn).toEqual(['builtin:health.hairline', 'builtin:health.visor']);
    expect(shown('vertical', [...health, installed], { type: 'health' })).toEqual([
      ...ids.filter((id) => !redrawn.includes(id)),
      '## packs',
      installed.id,
    ]);
  });

  it.each<[FrameShape, StyleDefinition]>([
    ['horizontal', tallPack],
    ['vertical', widePack],
  ])('keeps the style in use in a %s project, whatever its shape', (shape, inUse) => {
    const list = [wide, widePack, tallPack, secondTall];
    expect(shown(shape, list, { styleId: inUse.id })).toContain(inUse.id);
    expect(shown(shape, list, { styleId: inUse.id, open: false })).toEqual([inUse.id]);
    expect(shown(shape, list, { styleId: null })).not.toContain(inUse.id);
  });

  it('offers the one style the shape takes when the clip has none of those listed', () => {
    expect(shown('vertical', [wide, tallPack], { styleId: 'gone:combo.x' })).toEqual([
      '## packs',
      tallPack.id,
    ]);
  });

  it('is a heading alone when the style in use is the only one', () => {
    expect(shown('vertical', [wide, tallPack], { styleId: tallPack.id })).toEqual([]);
  });

  it('lists every style of a thumbnail, which has one shape', () => {
    const list = BUILTIN_STYLES.stylesOf('thumbnail').slice(0, 3).map(builtin);
    expect(shown('vertical', list, { type: 'thumbnail' })).toEqual(list.map(({ id }) => id));
  });
});

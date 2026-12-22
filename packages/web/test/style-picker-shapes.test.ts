/** The style picker for the two shapes of video: the styles made for the project's come first. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_STYLES, builtinSceneLooks } from '@ord/core';
import type { FrameShape, StyleDefinition } from '@ord/core';
import { stylePicker } from '../src/studio/panel/style-section.ts';
import type { StyleSectionInput } from '../src/studio/panel/style-section.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { loadProject, newState, projectMemory } from './project-fixtures.ts';

const [PLAIN, OTHER] = BUILTIN_STYLES.stylesOf('combo') as [StyleDefinition, StyleDefinition];
const pack = (id: string, orientation?: 'vertical'): StyleDefinition => ({
  ...PLAIN,
  id,
  name: id,
  pack: OTHER.pack ?? ({ fonts: [] } as unknown as NonNullable<StyleDefinition['pack']>),
  ...(orientation === undefined ? {} : { orientation }),
});
const builtin = ({ pack: _pack, ...style }: StyleDefinition): StyleDefinition => style;

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

/** What the picker shows, in order: its headings and the tiles, each by its style's id. */
function shown(
  shape: FrameShape,
  styles: readonly StyleDefinition[],
  { open = true, type = 'combo', styleId = styles[0]!.id } = {},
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
    folds: { isOpen: (_key: string, fallback: boolean) => open && fallback, setOpen: () => {} },
  } as unknown as StyleSectionInput) as unknown as FakeElement;
  return allOf(picker, '[data-studio], [data-style]').flatMap((node) => {
    const style = node.getAttribute('data-style');
    if (style !== null) return [style];
    const name = node.getAttribute('data-studio')!;
    if (name === 'styles-vertical' || name === 'styles-horizontal')
      return [`# ${node.textContent}`];
    return name === 'fold-style-packs' ? ['## packs'] : [];
  });
}

describe('the style picker', () => {
  const wide = builtin(PLAIN);
  const widePack = pack('test:combo.wide');
  const tallPack = pack('test:combo.tall', 'vertical');

  it('has no headings where every style is for the project’s shape', () => {
    expect(shown('horizontal', [wide, widePack])).toEqual([wide.id, '## packs', widePack.id]);
  });

  it('has the vertical styles first in a vertical project, and the others under them', () => {
    expect(shown('vertical', [wide, widePack, tallPack])).toEqual([
      '# Vertical',
      '## packs',
      tallPack.id,
      '# Horizontal',
      wide.id,
      '## packs',
      widePack.id,
    ]);
    expect(shown('vertical', [wide, widePack])[0]).toBe('# Horizontal');
  });

  it('offers a horizontal project the vertical ones too, below its own', () => {
    expect(shown('horizontal', [wide, tallPack])).toEqual([
      '# Horizontal',
      wide.id,
      '# Vertical',
      '## packs',
      tallPack.id,
    ]);
  });

  it('folded shows the style in use alone, whatever its shape', () => {
    const options = { open: false, styleId: tallPack.id };
    expect(shown('horizontal', [wide, widePack, tallPack], options)).toEqual([tallPack.id]);
  });

  it('is not grouped for a thumbnail, which has one shape', () => {
    expect(shown('vertical', [wide, builtin(OTHER)], { type: 'thumbnail' })).toEqual([
      wide.id,
      OTHER.id,
    ]);
  });
});

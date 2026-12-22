import { describe, expect, it } from 'vitest';
import { schemaAccepts } from '../../../test-support/json-schema.ts';
import type { ShrinkContext } from '../src/edit/shrink-transform.ts';
import { shrunkTracks } from '../src/edit/shrink-tracks.ts';
import { HORIZONTAL_PLAYFIELD } from '../src/edit/shrink-frame.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import {
  BUILTIN_LAYOUT_PRESETS,
  builtinLookNames,
} from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import type { LayoutPreset } from '../src/layout-presets/layout-preset.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import type { LayoutFile } from '../src/style-folders/layout-file.ts';
import { newFolder } from '../src/style-folders/new-folder.ts';
import { LAYOUT_SCHEMA_TEXT } from '../src/style-folders/schemas.ts';

const MADE = { appVersion: 'test', createdAt: '2026-01-01T00:00:00.000Z' };
const SCHEMA = JSON.parse(LAYOUT_SCHEMA_TEXT) as Record<string, unknown>;

const context: ShrinkContext = {
  styles: BUILTIN_STYLES,
  placeOf: (id) => {
    const pack = BUILTIN_PACKS.find(({ manifest }) => manifest.id === id);
    if (pack === undefined) return undefined;
    const { width, height, resize } = pack.manifest.box;
    return { placement: resize === 'fill' ? 'fill' : 'box', defaultBox: { width, height } };
  },
  boxOf: () => null,
  playfield: HORIZONTAL_PLAYFIELD,
};

function backFrom(preset: LayoutPreset): { again: LayoutPreset; unheld: string[] } {
  const { layout, unheld } = presetToLookFolder(preset);
  const json = JSON.parse(JSON.stringify(layout)) as unknown;
  const read = readLayoutFile(json);
  expect(read.problems).toEqual([]);
  expect(schemaAccepts(SCHEMA, SCHEMA, json)).toBe(true);
  return { again: lookFolderToPreset({ layout: read.layout!, styles: new Map() }, MADE), unheld };
}

const layoutOf = (): Record<string, unknown> =>
  structuredClone(
    presetToLookFolder(builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!)).layout,
  ) as LayoutFile & Record<string, unknown>;

describe.each(BUILTIN_LAYOUT_PRESETS.map((preset) => [preset.name, preset] as const))(
  '%s as the folder of a vertical video',
  (_name, builtin) => {
    it('comes back as it was', () => {
      const preset: LayoutPreset = { ...builtinAsLayoutPreset(builtin), shape: 'vertical' };
      const { again, unheld } = backFrom(preset);
      expect(unheld).toEqual([]);
      expect(again.shape).toBe('vertical');
      expect(again.parts).toEqual(preset.parts);
    });

    it('keeps where the play is when it is a horizontal one made smaller', () => {
      const preset: LayoutPreset = { ...builtinAsLayoutPreset(builtin), shape: 'vertical' };
      preset.parts.tracks = shrunkTracks(preset.parts.tracks!, context);
      const { tracks } = backFrom(preset).again.parts;
      expect(tracks!.horizontalPicture).toBe(true);
      const playfield = ({ video }: LayoutPresetTracks) =>
        video.find((track) => 'role' in track && track.role === 'playfield');
      expect(playfield(tracks!)).toEqual(playfield(preset.parts.tracks));
    });
  },
);

describe('the shape in layout.json', () => {
  it('is not written for a horizontal layout', () => {
    for (const name of builtinLookNames()) {
      const made = newFolder(name);
      if ('error' in made) throw new Error(made.error);
      const layout = JSON.parse(made.files.get('layout.json')!) as object;
      expect(layout, name).not.toHaveProperty('shape');
      expect(layout, name).not.toHaveProperty('horizontalPicture');
    }
  });

  it.each(['square', 'horizontal', null, 1])('is refused by name when it is %j', (shape) => {
    expect(readLayoutFile({ ...layoutOf(), shape }).problems).toEqual([
      { path: 'shape', message: expect.stringContaining('must be "vertical", or left out') },
    ]);
  });

  it.each([
    { horizontalPicture: true },
    { shape: 'vertical', horizontalPicture: false },
    { shape: 'vertical', horizontalPicture: 'yes' },
  ])('refuses %j by the name of the field', (fields) => {
    expect(readLayoutFile({ ...layoutOf(), ...fields }).problems).toEqual([
      { path: 'horizontalPicture', message: expect.stringMatching(/^must be /) },
    ]);
  });
});

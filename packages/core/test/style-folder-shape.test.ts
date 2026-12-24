import { describe, expect, it } from 'vitest';
import { schemaAccepts } from '../../../test-support/json-schema.ts';
import { notSaying } from '../../../test-support/scene-behind.ts';
import {
  BUILTIN_LAYOUT_PRESETS,
  builtinLookNames,
} from '../src/layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { layoutPresetOfShape } from '../src/layout-presets/layout-preset.ts';
import type { LayoutPreset } from '../src/layout-presets/layout-preset.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile, shapeOfLayout } from '../src/style-folders/layout-file.ts';
import type { LayoutFile } from '../src/style-folders/layout-file.ts';
import { guideText } from '../src/style-folders/guide.ts';
import { newFolder } from '../src/style-folders/new-folder.ts';
import { LAYOUT_SCHEMA_TEXT } from '../src/style-folders/schemas.ts';

const MADE = { appVersion: 'test', createdAt: '2026-01-01T00:00:00.000Z' };
const SCHEMA = JSON.parse(LAYOUT_SCHEMA_TEXT) as Record<string, unknown>;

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
      expect(again.parts).toEqual({
        ...preset.parts,
        scenes: notSaying(preset.parts.scenes!),
      });
    });
  },
);

describe('the shape in layout.json', () => {
  it('is not written for a horizontal layout', () => {
    for (const name of builtinLookNames().filter((look) => !look.endsWith('-vertical'))) {
      const made = newFolder(name);
      if ('error' in made) throw new Error(made.error);
      const layout = JSON.parse(made.files.get('layout.json')!) as object;
      expect(layout, name).not.toHaveProperty('shape');
      expect(layout, name).not.toHaveProperty('horizontalPicture');
    }
  });

  it('writes no scale for a horizontal layout preset, and lists the element', () => {
    const preset = structuredClone(builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!));
    const clips = preset.parts.tracks!.video.flatMap((track) =>
      'clips' in track ? track.clips : [],
    );
    clips[0]!.transform.scale.value = 0.5;
    const { unheld } = backFrom(preset);
    expect(JSON.stringify(presetToLookFolder(preset).layout)).not.toContain('"scale"');
    expect(unheld).toEqual([expect.stringMatching(/^timing and keyframes of /)]);
  });

  it.each(['horizontal', 'vertical'] as const)(
    'is not all there is to a %s layout preset without elements, which is said',
    (shape) => {
      const preset = layoutPresetOfShape(
        structuredClone(builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!)),
        shape,
      );
      delete preset.parts.tracks;
      expect(backFrom(preset).unheld).toEqual([
        expect.stringMatching(/^that the elements stay as they are/),
      ]);
    },
  );

  it.each(['square', 'horizontal', null, 1])('is refused by name when it is %j', (shape) => {
    expect(readLayoutFile({ ...layoutOf(), shape }).problems).toEqual([
      { path: 'shape', message: expect.stringContaining('must be "vertical", or left out') },
    ]);
  });

  it('takes the scale of an element in a vertical layout only', () => {
    const problemsOf = (scale: unknown, shape: object): unknown => {
      const layout = layoutOf();
      const [type] = Object.keys(layout.elements as object);
      (layout.elements as Record<string, object>)[type!] = { scale };
      return readLayoutFile({ ...layout, ...shape }).problems.map(({ path }) => path);
    };
    const accepts = (scale: unknown, shape: object): boolean => {
      const json = { ...layoutOf(), ...shape };
      const [type] = Object.keys(json.elements as object);
      return schemaAccepts(SCHEMA, SCHEMA, { ...json, elements: { [type!]: { scale } } });
    };
    expect(accepts(0.5625, { shape: 'vertical' })).toBe(true);
    expect(accepts(0.5625, {})).toBe(false);
    const at = [expect.stringMatching(/^elements\.[a-zA-Z]+\.scale$/)];
    expect(problemsOf(0.5625, { shape: 'vertical' })).toEqual([]);
    expect(problemsOf(0.5625, {})).toEqual(at);
    expect(problemsOf(0, { shape: 'vertical' })).toEqual(at);
    expect(problemsOf('1', { shape: 'vertical' })).toEqual(at);
  });

  it('reads a file of an earlier build with a horizontal picture, and drops the field', () => {
    const layout = { ...layoutOf(), shape: 'vertical', horizontalPicture: true };
    const read = readLayoutFile(layout);
    expect(read.problems).toEqual([]);
    expect(read.layout).not.toHaveProperty('horizontalPicture');
  });
});

describe('the playfield in layout.json', () => {
  const playfield = { x: 108, y: 467, width: 864, height: 648 };

  it('is there for a vertical look that places it, and refused in any other', () => {
    const made = newFolder('arc-vertical');
    if ('error' in made) throw new Error(made.error);
    expect(made.unheld).toEqual([]);
    const layout = JSON.parse(made.files.get('layout.json')!) as object;
    expect(layout).toMatchObject({ shape: 'vertical', playfield });
    const refused = (fields: object): void => {
      const json = { ...layoutOf(), ...fields };
      expect(readLayoutFile(json).problems).toEqual([
        { path: 'playfield', message: expect.stringMatching(/^must be /) },
      ]);
      expect(schemaAccepts(SCHEMA, SCHEMA, json)).toBe(false);
    };
    refused({ playfield });
    refused({ playfield: null, shape: 'vertical' });
  });

  it.each([200, 646.9, 649.1])('is refused by name when it is not 4:3 (864 by %d)', (height) => {
    const layout = { ...layoutOf(), shape: 'vertical', playfield: { ...playfield, height } };
    expect(readLayoutFile(layout).problems).toEqual([
      { path: 'playfield', message: expect.stringMatching(/^must be 4:3, .*height of 648/) },
    ]);
  });

  it('may be a pixel off 4:3, as whole numbers are', () => {
    const box = { x: 0, y: 0, width: 641, height: 481 };
    const layout = { ...layoutOf(), shape: 'vertical', playfield: box };
    expect(readLayoutFile(layout).problems).toEqual([]);
  });

  it.each([
    [{ ...playfield, height: 200 }, playfield],
    [
      { x: 0, y: 0, width: 1, height: 1 },
      { x: 0, y: 0, width: 1, height: 1 },
    ],
  ])('is written as the box that is drawn for %j, and read again', (rect, drawn) => {
    const preset: LayoutPreset = {
      ...structuredClone(builtinAsLayoutPreset(BUILTIN_LAYOUT_PRESETS[0]!)),
      shape: 'vertical',
    };
    for (const entry of preset.parts.tracks!.video)
      if ('role' in entry && entry.role === 'playfield') entry.transform!.rect = rect;
    const { again, unheld } = backFrom(preset);
    expect(unheld).toEqual([]);
    expect(presetToLookFolder(again).layout.playfield).toEqual(drawn);
  });
});

describe('the guide of a look folder', () => {
  it('says how big the frame of a vertical look is, and which keys are for it', () => {
    const [, section] = guideText('look').split('## layout.json');
    expect(section).toContain('its frame is 1080 × 1920');
    expect(section).not.toContain('horizontalPicture');
    expect(section).toContain('| `scale` |');
    expect(section).toContain('only in a project of its own shape');
  });
});

describe('the shape of the text of a layout.json', () => {
  it.each([
    ['{}', 'horizontal'],
    ['{"shape":"vertical"}', 'vertical'],
    ['{"shape":"vertical","horizontalPicture":true}', 'vertical'],
    ['null', 'horizontal'],
    ['{"shape":', 'horizontal'],
  ])('of %s is %s', (text, shape) => {
    expect(shapeOfLayout(text)).toBe(shape);
  });
});

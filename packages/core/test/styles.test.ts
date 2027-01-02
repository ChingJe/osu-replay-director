import { describe, expect, it } from 'vitest';
import { DEFAULT_BOARD_QUERY, boardQueryToOptions } from '../src/widgets/board-query.ts';
import { firstProblem } from '../src/field-checks.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { ELEMENT_TYPES, ELEMENT_TYPE_INFO, isElementType } from '../src/styles/element-types.ts';
import {
  acceptsValue,
  checkOptionShape,
  checkOptionValues,
  defaultOptions,
  resolveOptions,
  schemaProblem,
} from '../src/styles/option-schema.ts';
import type { OptionSchema, OptionSpec } from '../src/styles/option-schema.ts';
import {
  createStyleRegistry,
  defaultStyleId,
  resolveStyle,
  styleIdType,
} from '../src/styles/registry.ts';

const SCHEMA: OptionSchema = [
  { key: 'speed', kind: 'number', label: 'Speed', default: 600, min: 100, max: 1500, step: 50 },
  { key: 'colour', kind: 'colour', label: 'Colour', default: 'accent' },
  {
    key: 'sort',
    kind: 'enum',
    label: 'Sort',
    default: 'pp',
    choices: [
      { value: 'pp', label: 'pp' },
      { value: 'score', label: 'Score' },
    ],
  },
  { key: 'counts', kind: 'boolean', label: 'Counts', default: true },
  { key: 'footer', kind: 'text', label: 'Footer', default: 'Sorted by pp', maxLength: 40 },
  { key: 'font', kind: 'font', label: 'Font', default: 'numbers' },
  {
    key: 'left',
    kind: 'template',
    label: 'Left',
    default: '{stars} stars',
    maxLength: 200,
    purpose: 'scene',
  },
];

describe('option values', () => {
  it('accepts each kind of value in range and on the step', () => {
    const [speed, colour, sort, counts, footer, font] = SCHEMA as OptionSpec[];
    expect(acceptsValue(speed!, 650)).toBe(true);
    expect(acceptsValue(speed!, 640)).toBe(false);
    expect(acceptsValue(speed!, 1550)).toBe(false);
    expect(acceptsValue(speed!, Number.POSITIVE_INFINITY)).toBe(false);
    expect(acceptsValue(colour!, '#a0b1c2')).toBe(true);
    expect(acceptsValue(colour!, 'muted')).toBe(true);
    expect(acceptsValue(colour!, 'blue')).toBe(false);
    expect(acceptsValue(sort!, 'score')).toBe(true);
    expect(acceptsValue(sort!, 'combo')).toBe(false);
    expect(acceptsValue(counts!, 'true')).toBe(false);
    expect(acceptsValue(footer!, 'x'.repeat(40))).toBe(true);
    expect(acceptsValue(footer!, 'x'.repeat(41))).toBe(false);
    expect(acceptsValue(footer!, 'a\0b')).toBe(false);
    expect(acceptsValue(font!, 'outfit')).toBe(true);
    expect(acceptsValue(font!, 'display')).toBe(true);
    expect(acceptsValue(font!, 'Arial')).toBe(false);
  });

  it('fills in defaults and reports what was not used', () => {
    expect(resolveOptions(SCHEMA, { speed: 700, sort: 'combo', glow: true })).toEqual({
      values: { ...defaultOptions(SCHEMA), speed: 700 },
      issues: [
        { key: 'sort', problem: 'invalid' },
        { key: 'glow', problem: 'unknown' },
      ],
    });
    expect(resolveOptions(SCHEMA, null)).toEqual({ values: defaultOptions(SCHEMA), issues: [] });
    expect(resolveOptions(SCHEMA, [1, 2])).toEqual({ values: defaultOptions(SCHEMA), issues: [] });
  });

  it('checks values strictly against a schema', () => {
    const check = (value: unknown) =>
      firstProblem(() => checkOptionValues(SCHEMA, value, 'options'));
    const all = defaultOptions(SCHEMA);
    expect(check(all)).toBeNull();
    expect(check({ ...all, speed: 650, counts: false })).toBeNull();
    // A resolved set of values is complete: a later default must not change it.
    expect(check({})).toBe('options.speed must be present');
    expect(check({ ...all, font: undefined })).toBe(
      'options.font must be a number, true, false or a text',
    );
    const { font: _font, ...withoutFont } = all;
    expect(check(withoutFont)).toBe('options.font must be present');
    expect(check({ ...all, glow: true })).toBe('options.glow must be an option of the style');
    expect(check({ ...all, speed: 640 })).toBe('options.speed must be a valid number option');
    expect(check(JSON.parse('{"__proto__": 1}'))).toBe('options must be keyed by option keys');
  });

  it('checks the shape of values of styles it does not know', () => {
    const check = (value: unknown) => firstProblem(() => checkOptionShape(value, 'options'));
    expect(check({ any: 'text', n: 1, b: false })).toBeNull();
    expect(check({ nested: { a: 1 } })).toBe(
      'options.nested must be a number, true, false or a text',
    );
    expect(check({ 'bad key': 1 })).toBe('options must be keyed by option keys');
    expect(check(Object.fromEntries(Array.from({ length: 33 }, (_, i) => [`k${i}`, i])))).toBe(
      'options must be an object of at most 32 options',
    );
    expect(check({ big: 'x'.repeat(10_001) })).not.toBeNull();
    expect(check({ nan: Number.NaN })).not.toBeNull();
  });

  it('finds unsound schemas', () => {
    for (const bad of [Number.POSITIVE_INFINITY, Number.NaN]) {
      const range = {
        key: 'n',
        kind: 'number',
        label: 'N',
        default: 0,
        min: 0,
        max: 10,
        step: 1,
      } as const;
      expect(schemaProblem([{ ...range, max: bad }])).toBe('option n has no range');
      expect(schemaProblem([{ ...range, step: bad }])).toBe('option n has no range');
    }
    expect(schemaProblem(SCHEMA)).toBeNull();
    expect(schemaProblem([SCHEMA[0]!, SCHEMA[0]!])).toBe('option speed is listed twice');
    expect(
      schemaProblem([
        { key: 'n', kind: 'number', label: 'N', default: 5, min: 10, max: 1, step: 1 },
      ]),
    ).toBe('option n has no range');
    expect(
      schemaProblem([{ key: 'b', kind: 'boolean', label: 'B', default: 'yes' as never }]),
    ).toBe('option b has an invalid default');
    expect(schemaProblem([{ key: 'Bad', kind: 'boolean', label: 'B', default: true }])).toMatch(
      /key form/,
    );
  });
});

describe('the style registry', () => {
  it('lists sound built-in styles, each with its type in its id', () => {
    for (const style of BUILTIN_STYLES.styles) {
      expect(style.id.startsWith('builtin:')).toBe(true);
      expect(styleIdType(style.id)).toBe(style.type);
      expect(schemaProblem(style.options)).toBeNull();
    }
  });

  it('has a default style for every type that has a style, and for every scene', () => {
    for (const type of [...ELEMENT_TYPES, ...SCENE_KINDS]) {
      const styles = BUILTIN_STYLES.stylesOf(type);
      if (styles.length > 0) expect(BUILTIN_STYLES.defaultOf(type)?.id).toBe(defaultStyleId(type));
    }
    for (const kind of SCENE_KINDS) expect(BUILTIN_STYLES.defaultOf(kind)).not.toBeNull();
    for (const type of ['text', 'image', 'video'] as const) {
      expect(BUILTIN_STYLES.defaultOf(type)?.id).toBe(ELEMENT_TYPE_INFO[type].defaultStyle);
    }
    expect(isElementType('playerCard')).toBe(false);
  });

  it('declares the options of the overlay styles, each value checked against its range', () => {
    const options = (id: string) => defaultOptions(BUILTIN_STYLES.get(id)!.options);
    expect(options('builtin:keys.trail')).toEqual({
      speed: 600,
      k1: 'accent',
      k2: 'muted',
      fade: 60,
      counts: true,
    });
    expect(options('builtin:pp.plain')).toEqual({ size: 34, decimals: 0, plate: true });
    expect(options('builtin:leaderboard.avatar')).toMatchObject({ rows: 7, order: 'pp' });
    const trail = BUILTIN_STYLES.get('builtin:keys.trail')!.options;
    expect(resolveOptions(trail, { speed: 2000, k1: 'pink', fade: 50 })).toEqual({
      values: { ...options('builtin:keys.trail'), fade: 50 },
      issues: [
        { key: 'speed', problem: 'invalid' },
        { key: 'k1', problem: 'invalid' },
      ],
    });
    // Every leaderboard style sorts with the same option, which the playback reads.
    for (const style of BUILTIN_STYLES.stylesOf('leaderboard')) {
      expect(style.options.find((spec) => spec.key === 'order')?.kind).toBe('enum');
    }
  });

  it('declares the options of the elements the user adds', () => {
    const options = (id: string) => defaultOptions(BUILTIN_STYLES.get(id)!.options);
    expect(options('builtin:text.plain')).toEqual({
      text: 'New text',
      size: 40,
      colour: 'text',
      weight: 'bold',
      align: 'center',
      font: 'display',
      // A text can write the place on a leaderboard, so it has the board data (board-query.test.ts).
      ...boardQueryToOptions(DEFAULT_BOARD_QUERY),
    });
    const text = BUILTIN_STYLES.get('builtin:text.plain')!.options[0]!;
    expect(acceptsValue(text, 'x'.repeat(2000))).toBe(true);
    expect(acceptsValue(text, 'x'.repeat(2001))).toBe(false);
    expect(options('builtin:image.plain')).toEqual({ file: '', fit: 'contain' });
    // The picture style is a style pack; its options are those the native style had, the fit
    // value stretch being named fill.
    expect(BUILTIN_STYLES.get('builtin:image.plain')).toEqual({
      id: 'builtin:image.plain',
      type: 'image',
      name: 'Picture',
      needs: [],
      players: [],
      beatmapFields: [],
      options: [
        {
          key: 'file',
          kind: 'asset',
          label: 'Picture',
          default: '',
          types: ['png', 'jpeg', 'webp', 'gif'],
        },
        {
          key: 'fit',
          kind: 'enum',
          label: 'Fit',
          default: 'contain',
          choices: [
            { value: 'contain', label: 'Contain' },
            { value: 'cover', label: 'Cover' },
            { value: 'fill', label: 'Stretch' },
          ],
        },
      ],
      // Every style that is a pack says what it reads of its lists' items; this one has no list.
      reads: { items: {}, topPlayMods: false, rowMods: false },
    });
    const file = BUILTIN_STYLES.get('builtin:image.plain')!.options[0]!;
    expect(file).toMatchObject({ kind: 'asset', types: ['png', 'jpeg', 'webp', 'gif'] });
    expect(acceptsValue(file, 'a'.repeat(64))).toBe(true);
    expect(acceptsValue(file, '../x.png')).toBe(false);
  });

  it('keeps the ids of the built-in styles (stored layouts name them)', () => {
    expect(BUILTIN_STYLES.styles.map((style) => style.id)).toMatchSnapshot();
  });

  it('falls back to the type default for unknown and mistyped ids', () => {
    expect(
      resolveStyle(BUILTIN_STYLES, 'pp', 'builtin:pp.classic', {
        options: {},
        shape: 'horizontal',
      }),
    ).toEqual({
      style: BUILTIN_STYLES.get('builtin:pp.classic'),
      warning: null,
    });
    expect(
      resolveStyle(BUILTIN_STYLES, 'keys', 'builtin:keys.neon', {
        options: {},
        shape: 'horizontal',
      }),
    ).toEqual({
      style: BUILTIN_STYLES.get('builtin:keys.classic'),
      warning: {
        problem: 'unknown',
        styleId: 'builtin:keys.neon',
        type: 'keys',
        fallback: 'builtin:keys.classic',
      },
    });
    expect(
      resolveStyle(BUILTIN_STYLES, 'combo', 'builtin:pp.classic', {
        options: {},
        shape: 'horizontal',
      }).warning?.problem,
    ).toBe('wrongType');
    // A type none of whose styles a registry has.
    const noVideo = createStyleRegistry(
      BUILTIN_STYLES.styles.filter((style) => style.type !== 'video'),
    );
    expect(
      resolveStyle(noVideo, 'video', 'builtin:video.plain', { options: {}, shape: 'horizontal' }),
    ).toEqual({
      style: null,
      warning: {
        problem: 'unknown',
        styleId: 'builtin:video.plain',
        type: 'video',
        fallback: null,
      },
    });
    expect(
      resolveStyle(BUILTIN_STYLES, 'pp', 'pack:pp.neon', { options: {}, shape: 'horizontal' })
        .warning?.fallback,
    ).toBe('builtin:pp.classic');
  });

  it('refuses malformed definitions', () => {
    const pp = BUILTIN_STYLES.get('builtin:pp.classic')!;
    expect(() => createStyleRegistry([pp, pp])).toThrow(/twice/);
    expect(() => createStyleRegistry([{ ...pp, type: 'combo' }])).toThrow(/not an id/);
    expect(() => createStyleRegistry([{ ...pp, id: 'pp.classic' }])).toThrow(/not an id/);
    expect(styleIdType('builtin:pp')).toBeNull();
  });
});

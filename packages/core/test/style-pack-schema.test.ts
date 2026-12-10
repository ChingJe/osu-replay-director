import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { schemaAccepts } from '../../../test-support/json-schema.ts';
import { STYLE_PACK_LIMITS } from '../src/style-packs/limits.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../src/style-packs/types.ts';
import { PACK_TYPES, validateStylePack } from '../src/style-packs/validate.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { EXAMPLE_PACKS, examplePack, followPack, minimalPack } from './style-pack-fixtures.ts';

const SCHEMA = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../../docs/reference/style-pack.schema.json', import.meta.url)),
    'utf8',
  ),
) as Record<string, unknown>;

type Json = Record<string, unknown>;

function change(edit: (pack: Json) => void): Json {
  const pack = minimalPack();
  edit(pack);
  return pack;
}

/** The smallest pack of version 3, changed by `edit`. */
function version3(edit: (pack: Json) => void): Json {
  return change((pack) => {
    pack.formatVersion = 3;
    edit(pack);
  });
}

describe('the JSON Schema of style.json', () => {
  it('accepts the example packs the validator accepts', () => {
    for (const name of EXAMPLE_PACKS) {
      expect(schemaAccepts(SCHEMA, SCHEMA, examplePack(name)), name).toBe(true);
    }
    expect(schemaAccepts(SCHEMA, SCHEMA, minimalPack())).toBe(true);
  });

  it('accepts every built-in pack as it is', () => {
    for (const { manifest } of BUILTIN_PACKS) {
      expect(schemaAccepts(SCHEMA, SCHEMA, manifest), manifest.id).toBe(true);
    }
  });

  it('knows the format versions the validator knows', () => {
    const listed = ((SCHEMA.properties as Json).formatVersion as { enum: number[] }).enum;
    expect(listed).toEqual(
      Array.from({ length: STYLE_PACK_FORMAT_VERSION }, (_unused, index) => index + 1),
    );
    for (const version of listed) {
      const pack = change((p) => (p.formatVersion = version));
      expect(schemaAccepts(SCHEMA, SCHEMA, pack), `version ${version}`).toBe(true);
      expect(validateStylePack(pack, ['style.json']).ok, `version ${version}`).toBe(true);
    }
  });

  it('lists overflow, textEdge, fitSpacing and the slant of a plate, which a pack of version 3 may write', () => {
    const cut = {
      key: 'cut',
      kind: 'enum',
      label: 'Cut',
      default: 'clip',
      choices: [
        { value: 'clip', label: 'Keep' },
        { value: 'ellipsis', label: 'Ellipsis' },
      ],
    };
    const edge = {
      key: 'edge',
      kind: 'enum',
      label: 'Edge',
      default: 'font',
      choices: [
        { value: 'font', label: 'Font' },
        { value: 'cap', label: 'Capitals' },
      ],
    };
    const good: Json[] = [
      { maxWidth: 50, minShrink: 0.5, overflow: 'ellipsis' },
      { overflow: 'clip' },
      { maxWidth: 50, minShrink: 0.5, overflow: 'var(--cut)' },
      { valign: 'middle', textEdge: 'cap' },
      { textEdge: 'font' },
      { valign: 'baseline', textEdge: 'var(--edge)' },
      { letterSpacing: '0.3em', fitSpacing: 2 },
      { fitSpacing: '0.1em' },
      { fitSpacing: 'theme.letterSpacing * 20' },
      { plate: { fill: '#fff', slant: 4 } },
      { plate: { fill: '#fff', slant: 0, radius: 2, padding: [4, 0], height: 20 } },
      { plate: { fill: '#fff', slant: 'box.height / 4' } },
    ];
    for (const node of good) {
      const pack = change((p) => {
        p.formatVersion = 3;
        p.params = [cut, edge];
        p.root = [{ type: 'text', text: 'a', ...node }];
      });
      expect(schemaAccepts(SCHEMA, SCHEMA, pack), JSON.stringify(node)).toBe(true);
      expect(validateStylePack(pack, ['style.json']).ok, JSON.stringify(node)).toBe(true);
    }
  });

  it('says of each of the four that it needs version 3, and of the slant that it takes no stroke', () => {
    const text = ((SCHEMA.$defs as Json)['node-text'] as { properties: Record<string, Json> })
      .properties;
    const plate = (text.plate as { properties: Record<string, Json> }).properties;
    for (const property of [text.overflow, text.textEdge, text.fitSpacing, plate.slant]) {
      expect(property?.description).toContain('Needs formatVersion 3');
    }
    expect(plate.slant!.description).toMatch(/cannot be used .*with a stroke/);
    expect(text.fitSpacing!.description).toMatch(/cannot be used .*wraps/);
    const version = (SCHEMA.properties as Record<string, Json>).formatVersion!;
    expect(version.description).toContain('fitSpacing');
  });

  it('accepts the scene of a scene’s pack, and refuses a scene it would not read', () => {
    const scene = (value: unknown): Json =>
      change((p) => {
        p.type = 'results';
        p.id = 'test:results.plain';
        p.box = { width: 1920, height: 1080, resize: 'scale' };
        p.place = { x: 0, y: 0 };
        p.scene = value;
        p.root = [{ type: 'text', text: '{player.name}', x: 0, y: 0, size: 40 }];
      });
    const good = { natural: 4200, settle: 1800, in: 0, out: 400, background: { blur: 28 } };
    expect(schemaAccepts(SCHEMA, SCHEMA, scene(good))).toBe(true);
    expect(validateStylePack(scene(good), ['style.json']).ok).toBe(true);
    for (const bad of [
      { natural: 999 },
      { natural: 4200, in: 2001 },
      { natural: 4200, background: { dim: 2 } },
      { natural: 4200, extra: true },
      {},
    ]) {
      expect(schemaAccepts(SCHEMA, SCHEMA, scene(bad)), JSON.stringify(bad)).toBe(false);
      expect(validateStylePack(scene(bad), ['style.json']).ok).toBe(false);
    }
  });

  it('accepts a leaderboard pack that follows the play, and refuses the options it would not read', () => {
    expect(schemaAccepts(SCHEMA, SCHEMA, followPack())).toBe(true);
    expect(validateStylePack(followPack(), ['style.json']).ok).toBe(true);
    const withFollow = (follow: unknown): Json => ({ ...followPack(), follow });
    const good = [
      { rows: 8, anchor: 'middle', duration: 300 },
      { rows: 'var(--rows)', anchor: 'var(--anchor)', duration: 'var(--scrollTime)' },
      { rows: 8, anchor: 'second', duration: 0, places: 6, stretch: 'var(--stretch)' },
    ];
    for (const follow of good) {
      expect(schemaAccepts(SCHEMA, SCHEMA, withFollow(follow)), JSON.stringify(follow)).toBe(true);
    }
    const bad = [
      { rows: 8, anchor: 'bottom' },
      { anchor: 'bottom', duration: 300 },
      { rows: 8, duration: 300 },
      { rows: 8, anchor: 'top', duration: 300 },
      { rows: 8, anchor: 'bottom', duration: 300, speed: 2 },
      { rows: true, anchor: 'bottom', duration: 300 },
      { rows: 8, anchor: 'hp', duration: 300 },
      'rows',
    ];
    for (const follow of bad) {
      expect(schemaAccepts(SCHEMA, SCHEMA, withFollow(follow)), JSON.stringify(follow)).toBe(false);
      expect(validateStylePack(withFollow(follow), ['style.json']).ok).toBe(false);
    }
  });

  it('accepts the pack of a thumbnail', () => {
    const pack = change((p) => {
      p.type = 'thumbnail';
      p.id = 'test:thumbnail.plain';
      p.box = { width: 1280, height: 720, resize: 'scale' };
      p.place = { x: 0, y: 0 };
      p.root = [{ type: 'text', text: '{token.player}', x: 0, y: 0, size: 40 }];
    });
    expect(schemaAccepts(SCHEMA, SCHEMA, pack)).toBe(true);
    expect(validateStylePack(pack, ['style.json']).ok).toBe(true);
  });

  it('accepts the outline, the glow, a gradient colour and the blur of an image, within their limits', () => {
    const rooted = (node: Json): Json => change((p) => (p.root = [node]));
    const good: Json[] = [
      { type: 'text', text: 'a', outline: { width: 32, colour: '#000' } },
      { type: 'text', text: 'a', outline: { width: 'hp * 4', colour: '#000' } },
      { type: 'text', text: 'a', glow: { blur: 64, colour: '#fff', strength: 3 } },
      { type: 'text', text: 'a', glow: { blur: 8, colour: '#fff' } },
      { type: 'text', text: 'a', colour: 'radial-gradient(circle, #fff, #000 120%)' },
      { type: 'image', src: 'player.avatar', blur: 64 },
      { type: 'image', src: 'player.avatar', blur: 'hp * 8' },
    ];
    for (const node of good) {
      expect(schemaAccepts(SCHEMA, SCHEMA, rooted(node)), JSON.stringify(node)).toBe(true);
      expect(validateStylePack(rooted(node), ['style.json']).ok, JSON.stringify(node)).toBe(true);
    }
    const bad: Json[] = [
      { type: 'text', text: 'a', outline: { width: 33, colour: '#000' } },
      { type: 'text', text: 'a', outline: { colour: '#000' } },
      { type: 'text', text: 'a', outline: { width: 2, colour: '#000', blur: 1 } },
      { type: 'text', text: 'a', glow: { blur: 65, colour: '#fff' } },
      { type: 'text', text: 'a', glow: { blur: 8, colour: '#fff', strength: 4 } },
      { type: 'text', text: 'a', glow: { blur: 8, colour: '#fff', strength: 0 } },
      { type: 'text', text: 'a', glow: { colour: '#fff' } },
      { type: 'image', src: 'player.avatar', blur: 65 },
      { type: 'image', src: 'player.avatar', blur: -1 },
    ];
    for (const node of bad) {
      expect(schemaAccepts(SCHEMA, SCHEMA, rooted(node)), JSON.stringify(node)).toBe(false);
      expect(validateStylePack(rooted(node), ['style.json']).ok, JSON.stringify(node)).toBe(false);
    }
  });

  it('accepts a trimmed, capped and joined line and italic text', () => {
    const pack = change((p) => {
      p.root = [
        {
          type: 'group',
          italic: true,
          children: [
            {
              type: 'polygon',
              close: 'none',
              points: [
                [0, 0],
                [10, 10],
              ],
              trimStart: 0.1,
              trimEnd: 'hp',
              stroke: { width: 2, colour: '#fff', cap: 'round', join: 'bevel' },
            },
            { type: 'text', text: 'a', italic: false },
          ],
        },
      ];
    });
    expect(schemaAccepts(SCHEMA, SCHEMA, pack)).toBe(true);
    expect(validateStylePack(pack, ['style.json']).ok).toBe(true);
  });

  it('accepts translate, a group that hugs and centres, and the padding of a hug', () => {
    const pack = change((p) => {
      p.keyframes = { rise: { '0%': { translate: [0, 34] }, '100%': { translate: [0, 0] } } };
      p.root = [
        {
          type: 'group',
          hug: true,
          padding: [4, 'box.width / 10', 4, 0],
          centerX: 'box.width > 1',
          centerY: false,
          translate: [1, 'hp'],
          animations: [{ keyframes: 'rise', while: 'true', duration: 100 }],
          children: [{ type: 'rect', width: '100%', height: '100%', translate: [0, 2] }],
        },
      ];
    });
    expect(schemaAccepts(SCHEMA, SCHEMA, pack)).toBe(true);
    expect(validateStylePack(pack, ['style.json']).ok).toBe(true);
  });

  it('accepts a text that shrinks in both directions, also when it wraps', () => {
    const pack = change((p) => {
      p.params = [
        {
          key: 'how',
          kind: 'enum',
          label: 'Shrink',
          default: 'x',
          choices: [
            { value: 'x', label: 'Width' },
            { value: 'both', label: 'Both' },
          ],
        },
      ];
      p.root = [
        { type: 'text', text: 'a', maxWidth: 50, shrink: 'both', minShrink: 0.35 },
        { type: 'text', text: 'a', wrap: true, width: 80, maxWidth: 50, shrink: 'var(--how)' },
        { type: 'text', text: 'a', maxWidth: 50, minShrink: 'box.width / 1000' },
        { type: 'text', text: 'a', wrap: true, width: 80, maxHeight: 50, shrink: 'both' },
        { type: 'text', text: 'a', wrap: true, width: 30, lineHeight: 1.25 },
        { type: 'rect', stroke: { width: 2, colour: '#fff', align: 'outside' } },
        { type: 'ellipse', stroke: { width: 2, colour: '#fff', align: 'center' } },
        {
          type: 'image',
          src: 'beatmap.background',
          stroke: { width: 2, colour: '#fff', align: 'inside' },
        },
        {
          type: 'text',
          text: 'a',
          plate: {
            fill: 'linear-gradient(0deg, #fff, #000)',
            stroke: { width: 1, colour: '#fff' },
            radius: 4,
            padding: [6, 'box.width / 100'],
            height: 20,
          },
        },
      ];
    });
    expect(schemaAccepts(SCHEMA, SCHEMA, pack)).toBe(true);
    expect(validateStylePack(pack, ['style.json']).ok).toBe(true);
  });

  it('has the maxima of the limits table', () => {
    // Each entry: the places of the schema that state a maximum, as paths that end the way the
    // listed pattern does, the keyword, and the limit that must equal it.
    const L = STYLE_PACK_LIMITS;
    const MAXIMA: [RegExp, string, number][] = [
      [/^properties\.name$/, 'maxLength', L.nameChars],
      [/^properties\.author$/, 'maxLength', L.authorChars],
      [/^properties\.license$/, 'maxLength', L.licenseChars],
      [/^properties\.description$/, 'maxLength', L.descriptionChars],
      [/^properties\.notice$/, 'maxLength', L.noticeChars],
      [/^properties\.box\.properties\.width$/, 'maximum', L.boxWidth],
      [/^properties\.box\.properties\.height$/, 'maximum', L.boxHeight],
      [/^properties\.params$/, 'maxItems', L.params],
      [/^properties\.vars$/, 'maxProperties', L.vars],
      [/^properties\.assets$/, 'maxProperties', L.images],
      [/^properties\.fonts$/, 'maxProperties', L.fonts],
      [/^properties\.keyframes$/, 'maxProperties', L.keyframeSets],
      [/^properties\.keyframes\.additionalProperties$/, 'maxProperties', L.keyframesPerSet],
      [/^\$defs\.expr$/, 'maxLength', L.expressionChars],
      [/^\$defs\.node-\w+\.properties\.animations$/, 'maxItems', L.animationsPerNode],
      [/^\$defs\.shadow\.properties\.blur\.oneOf\.0$/, 'maximum', L.shadowBlur],
      [/^\$defs\.node-repeat\.properties\.max$/, 'maximum', L.repeatItems],
      [/^\$defs\.param\.oneOf\.\d+\.properties\.help$/, 'maxLength', L.helpChars],
      [/^\$defs\.param\.oneOf\.4\.properties\.maxLength$/, 'maximum', L.textChars],
      [/^\$defs\.param\.oneOf\.5\.properties\.maxLength$/, 'maximum', L.wrappedTextChars],
    ];
    const found: [string, string, number][] = [];
    const walk = (value: unknown, path: string[]): void => {
      if (Array.isArray(value)) {
        for (const [index, item] of value.entries()) walk(item, [...path, String(index)]);
      } else if (value !== null && typeof value === 'object') {
        for (const [key, inner] of Object.entries(value)) {
          if (typeof inner === 'number') found.push([path.join('.'), key, inner]);
          else walk(inner, [...path, key]);
        }
      }
    };
    walk(SCHEMA, []);
    for (const [pattern, keyword, limit] of MAXIMA) {
      const places = found.filter(([path, key]) => pattern.test(path) && key === keyword);
      expect(places.length, `${pattern} ${keyword} is in the schema`).toBeGreaterThan(0);
      for (const [path, , value] of places) expect(value, `${path} ${keyword}`).toBe(limit);
    }
  });

  it('lists the same element types as the validator', () => {
    const listed = ((SCHEMA.properties as Json).type as { enum: string[] }).enum;
    expect([...listed].sort()).toEqual([...PACK_TYPES].sort());
  });

  // Each of these is wrong in shape: the schema and the validator must both refuse it.
  const SHAPE_ERRORS: [string, Json][] = [
    ['an unknown top-level key', change((p) => (p.extra = 1))],
    ['no root', change((p) => delete p.root)],
    ['an empty root', change((p) => (p.root = []))],
    ['a bad id', change((p) => (p.id = 'Bad'))],
    ['a long name', change((p) => (p.name = 'x'.repeat(41)))],
    ['a bad version', change((p) => (p.version = '1'))],
    ['a bad format', change((p) => (p.format = 'x'))],
    ['a newer format version', change((p) => (p.formatVersion = 4))],
    ['a box with no height', change((p) => (p.box = { width: 1 }))],
    ['a place with an extra key', change((p) => (p.place = { x: 1, y: 1, z: 1 }))],
    ['an unknown node type', change((p) => (p.root = [{ type: 'blob' }]))],
    ['a property of another node type', change((p) => (p.root = [{ type: 'rect', src: 'x' }]))],
    ['a text node without text', change((p) => (p.root = [{ type: 'text' }]))],
    [
      'a repeat without max',
      change((p) => (p.root = [{ type: 'repeat', count: 1, item: { type: 'rect' } }])),
    ],
    [
      'a repeat with max over 200',
      change((p) => (p.root = [{ type: 'repeat', count: 1, max: 201, item: { type: 'rect' } }])),
    ],
    [
      'a repeat with a key and no move',
      change(
        (p) =>
          (p.root = [
            { type: 'repeat', each: 'hitError.marks', max: 3, key: 'x', item: { type: 'rect' } },
          ]),
      ),
    ],
    [
      'a repeat with a move and no key',
      change(
        (p) =>
          (p.root = [
            {
              type: 'repeat',
              each: 'hitError.marks',
              max: 3,
              move: { duration: 1 },
              item: { type: 'rect' },
            },
          ]),
      ),
    ],
    [
      'a move with an unknown property',
      change(
        (p) =>
          (p.root = [
            {
              type: 'repeat',
              each: 'hitError.marks',
              max: 3,
              key: 'x',
              move: { duration: 1, delay: 3 },
              item: { type: 'rect' },
            },
          ]),
      ),
    ],
    [
      'a wrap that is not a switch',
      change((p) => (p.root = [{ type: 'text', text: 'a', wrap: 3 }])),
    ],
    [
      'a template parameter over 2000 characters',
      change(
        (p) =>
          (p.params = [
            {
              key: 'a',
              kind: 'template',
              label: 'x',
              default: '',
              maxLength: 2001,
              purpose: 'scene',
            },
          ]),
      ),
    ],
    ['a bad blend', change((p) => (p.root = [{ type: 'rect', blend: 'burn' }]))],
    ['a shadow without colour', change((p) => (p.root = [{ type: 'rect', shadow: { blur: 1 } }]))],
    [
      'a blur over 32',
      change((p) => (p.root = [{ type: 'rect', shadow: { blur: 33, colour: '#000' } }])),
    ],
    [
      'an expression over 512 characters',
      change((p) => (p.root = [{ type: 'rect', x: '1'.repeat(513) }])),
    ],
    [
      'a bad parameter key',
      change((p) => (p.params = [{ key: 'Bad', kind: 'boolean', label: 'x', default: true }])),
    ],
    [
      'an unknown parameter kind',
      change((p) => (p.params = [{ key: 'a', kind: 'odd', label: 'x', default: true }])),
    ],
    [
      'a number parameter without a range',
      change((p) => (p.params = [{ key: 'a', kind: 'number', label: 'x', default: 1 }])),
    ],
    [
      'an asset parameter with no types',
      change((p) => (p.params = [{ key: 'a', kind: 'asset', label: 'x', default: '' }])),
    ],
    [
      'an asset parameter that takes a video',
      change(
        (p) => (p.params = [{ key: 'a', kind: 'asset', label: 'x', default: '', types: ['mp4'] }]),
      ),
    ],
    [
      'an asset parameter with a default file',
      change(
        (p) =>
          (p.params = [
            { key: 'a', kind: 'asset', label: 'x', default: 'a'.repeat(64), types: ['png'] },
          ]),
      ),
    ],
    [
      'an image parameter with library',
      change(
        (p) =>
          (p.params = [
            { key: 'a', kind: 'image', label: 'x', default: '', choices: ['b'], library: true },
          ]),
      ),
    ],
    [
      'a stroke cap that is no keyword',
      change(
        (p) =>
          (p.root = [
            {
              type: 'polygon',
              points: [
                [0, 0],
                [1, 1],
              ],
              stroke: { width: 1, colour: '#fff', cap: 'pointy' },
            },
          ]),
      ),
    ],
    [
      'a stroke join that is no keyword',
      change(
        (p) =>
          (p.root = [
            {
              type: 'polygon',
              points: [
                [0, 0],
                [1, 1],
              ],
              stroke: { width: 1, colour: '#fff', join: 'butt' },
            },
          ]),
      ),
    ],
    [
      'a stroke cap on a rect',
      change(
        (p) => (p.root = [{ type: 'rect', stroke: { width: 1, colour: '#fff', cap: 'round' } }]),
      ),
    ],
    [
      'a translate of three numbers',
      change((p) => (p.root = [{ type: 'rect', translate: [1, 2, 3] }])),
    ],
    [
      'a shrink that is no keyword',
      change((p) => (p.root = [{ type: 'text', text: 'a', shrink: 'y' }])),
    ],
    ['a minShrink over 1', change((p) => (p.root = [{ type: 'text', text: 'a', minShrink: 1.5 }]))],
    ['a minShrink below 0', change((p) => (p.root = [{ type: 'text', text: 'a', minShrink: -1 }]))],
    ['a shrink on a rect', change((p) => (p.root = [{ type: 'rect', shrink: 'both' }]))],
    [
      'a lineHeight below 0.8',
      change((p) => (p.root = [{ type: 'text', text: 'a', lineHeight: 0.5 }])),
    ],
    ['a lineHeight over 3', change((p) => (p.root = [{ type: 'text', text: 'a', lineHeight: 4 }]))],
    ['a plate without a fill', change((p) => (p.root = [{ type: 'text', text: 'a', plate: {} }]))],
    [
      'a plate with a shadow',
      change((p) => (p.root = [{ type: 'text', text: 'a', plate: { fill: '#fff', shadow: {} } }])),
    ],
    [
      'a plate padding of three',
      change(
        (p) =>
          (p.root = [{ type: 'text', text: 'a', plate: { fill: '#fff', padding: [1, 2, 3] } }]),
      ),
    ],
    [
      'a plate with a negative radius',
      change((p) => (p.root = [{ type: 'text', text: 'a', plate: { fill: '#fff', radius: -1 } }])),
    ],
    ['a plate on a rect', change((p) => (p.root = [{ type: 'rect', plate: { fill: '#fff' } }]))],
    [
      'an overflow that is no keyword',
      version3((p) => (p.root = [{ type: 'text', text: 'a', overflow: 'fade' }])),
    ],
    ['an overflow on a rect', version3((p) => (p.root = [{ type: 'rect', overflow: 'clip' }]))],
    [
      'a textEdge that is no keyword',
      version3((p) => (p.root = [{ type: 'text', text: 'a', textEdge: 'ink' }])),
    ],
    [
      'a fitSpacing on a group',
      version3((p) => (p.root = [{ type: 'group', fitSpacing: 2, children: [] }])),
    ],
    [
      'a textEdge on a group',
      version3((p) => (p.root = [{ type: 'group', textEdge: 'font', children: [] }])),
    ],
    [
      'a plate with a negative slant',
      version3((p) => (p.root = [{ type: 'text', text: 'a', plate: { fill: '#fff', slant: -1 } }])),
    ],
    [
      'a plate with a slant that is a switch',
      version3(
        (p) => (p.root = [{ type: 'text', text: 'a', plate: { fill: '#fff', slant: true } }]),
      ),
    ],
    [
      'a stroke align that is no keyword',
      change(
        (p) => (p.root = [{ type: 'rect', stroke: { width: 1, colour: '#fff', align: 'middle' } }]),
      ),
    ],
    [
      'a stroke align on a polygon',
      change(
        (p) =>
          (p.root = [
            {
              type: 'polygon',
              points: [
                [0, 0],
                [1, 1],
              ],
              stroke: { width: 1, colour: '#fff', align: 'center' },
            },
          ]),
      ),
    ],
    [
      'a stroke align on a plate',
      change(
        (p) =>
          (p.root = [
            {
              type: 'text',
              text: 'a',
              plate: { fill: '#fff', stroke: { width: 1, colour: '#fff', align: 'center' } },
            },
          ]),
      ),
    ],
    ['a hug on a rect', change((p) => (p.root = [{ type: 'rect', hug: true }]))],
    ['a centerX on a text', change((p) => (p.root = [{ type: 'text', text: 'a', centerX: true }]))],
    [
      'a padding of three sides',
      change((p) => (p.root = [{ type: 'group', hug: true, padding: [1, 2, 3], children: [] }])),
    ],
    [
      'a hug that is not a switch',
      change((p) => (p.root = [{ type: 'group', hug: 3, children: [] }])),
    ],
    ['a trim on a rect', change((p) => (p.root = [{ type: 'rect', trimEnd: 0.5 }]))],
    [
      'an italic that is not a switch',
      change((p) => (p.root = [{ type: 'text', text: 'a', italic: 3 }])),
    ],
    [
      'an image fit that is no keyword',
      change((p) => (p.root = [{ type: 'image', fit: 'stretch' }])),
    ],
    [
      'an enum with one choice',
      change(
        (p) =>
          (p.params = [
            {
              key: 'a',
              kind: 'enum',
              label: 'x',
              default: 'a',
              choices: [{ value: 'a', label: 'A' }],
            },
          ]),
      ),
    ],
    ['a bad variable name', change((p) => (p.vars = { Bad: '1' }))],
    ['a variable that is not a text', change((p) => (p.vars = { a: 1 }))],
    ['an image path outside images/', change((p) => (p.assets = { a: { file: 'x/a.png' } }))],
    [
      'a font without a licence',
      change((p) => (p.fonts = { a: { file: 'fonts/a.ttf', family: 'A' } })),
    ],
    ['a keyframe percentage over 100', change((p) => (p.keyframes = { a: { '101%': { x: 1 } } }))],
    [
      'an animation with neither on nor while',
      change((p) => (p.root = [{ type: 'rect', animations: [{ keyframes: 'a', duration: 1 }] }])),
    ],
    [
      'more than eight animations',
      change(
        (p) =>
          (p.root = [
            {
              type: 'rect',
              animations: new Array(9).fill({ keyframes: 'a', on: 'miss', duration: 1 }),
            },
          ]),
      ),
    ],
  ];

  it.each(SHAPE_ERRORS)('refuses %s, as the validator does', (_name, pack) => {
    expect(schemaAccepts(SCHEMA, SCHEMA, pack)).toBe(false);
    expect(validateStylePack(pack, ['style.json']).ok).toBe(false);
  });

  // The schema only checks shape: these are sound in shape and are refused by the validator.
  const SEMANTIC_ERRORS: [string, Json][] = [
    ['a name nothing provides', change((p) => (p.root = [{ type: 'rect', x: 'nonsense' }]))],
    ['a type mismatch', change((p) => (p.root = [{ type: 'rect', x: 'hp + theme.accent' }]))],
    [
      'a parameter default out of range',
      change(
        (p) =>
          (p.params = [
            { key: 'a', kind: 'number', label: 'x', default: 5, min: 0, max: 1, step: 1 },
          ]),
      ),
    ],
    [
      'a keyword that reads a parameter that is no enum',
      change((p) => {
        p.params = [{ key: 'a', kind: 'boolean', label: 'x', default: true }];
        p.root = [{ type: 'image', src: 'beatmap.background', fit: 'var(--a)' }];
      }),
    ],
    [
      'a keyword that reads an enum with a choice that is no keyword',
      change((p) => {
        p.params = [
          {
            key: 'a',
            kind: 'enum',
            label: 'x',
            default: 'fill',
            choices: [
              { value: 'fill', label: 'Fill' },
              { value: 'stretch', label: 'Stretch' },
            ],
          },
        ];
        p.root = [{ type: 'image', src: 'beatmap.background', fit: 'var(--a)' }];
      }),
    ],
    ['an id that disagrees with the type', change((p) => (p.type = 'combo'))],
    [
      'a moving list that has no record',
      change(
        (p) =>
          (p.root = [
            {
              type: 'repeat',
              each: 'play.modList',
              max: 3,
              key: 'item.acronym',
              move: { duration: 300 },
              item: { type: 'rect' },
            },
          ]),
      ),
    ],
    [
      'a trim on a closed polygon',
      change(
        (p) =>
          (p.root = [
            {
              type: 'polygon',
              points: [
                [0, 0],
                [1, 1],
              ],
              trimEnd: 0.5,
              stroke: { width: 1, colour: '#fff' },
            },
          ]),
      ),
    ],
    [
      'a trim on a polygon without a stroke',
      change(
        (p) =>
          (p.root = [
            {
              type: 'polygon',
              close: 'none',
              points: [
                [0, 0],
                [1, 1],
              ],
              trimEnd: 0.5,
            },
          ]),
      ),
    ],
    [
      'a trim beyond 1',
      change(
        (p) =>
          (p.root = [
            {
              type: 'polygon',
              close: 'none',
              points: [
                [0, 0],
                [1, 1],
              ],
              trimEnd: 1.5,
              stroke: { width: 1, colour: '#fff' },
            },
          ]),
      ),
    ],
    ['a variable loop', change((p) => (p.vars = { a: 'var(--b)', b: 'var(--a)' }))],
    [
      'a slanted plate with a stroke',
      version3(
        (p) =>
          (p.root = [
            {
              type: 'text',
              text: 'a',
              plate: { fill: '#fff', slant: 4, stroke: { width: 1, colour: '#000' } },
            },
          ]),
      ),
    ],
    [
      'an overflow in a pack of version 2',
      change((p) => {
        p.formatVersion = 2;
        p.root = [{ type: 'text', text: 'a', maxWidth: 50, minShrink: 0.5, overflow: 'ellipsis' }];
      }),
    ],
    [
      'a textEdge in a pack of version 2',
      change((p) => {
        p.formatVersion = 2;
        p.root = [{ type: 'text', text: 'a', valign: 'middle', textEdge: 'cap' }];
      }),
    ],
    [
      'a fitSpacing in a pack of version 2',
      change((p) => {
        p.formatVersion = 2;
        p.root = [{ type: 'text', text: 'a', fitSpacing: 2 }];
      }),
    ],
    [
      'the slant of a plate in a pack of version 2',
      change((p) => {
        p.formatVersion = 2;
        p.root = [{ type: 'text', text: 'a', plate: { fill: '#fff', slant: 4 } }];
      }),
    ],
    [
      'an ellipsis with no room to be cut to',
      version3((p) => (p.root = [{ type: 'text', text: 'a', overflow: 'ellipsis' }])),
    ],
    [
      'a fitSpacing on a text that wraps',
      version3(
        (p) => (p.root = [{ type: 'text', text: 'a', width: 50, wrap: true, fitSpacing: 2 }]),
      ),
    ],
    [
      'a cap edge on a text held by its top',
      version3((p) => (p.root = [{ type: 'text', text: 'a', textEdge: 'cap' }])),
    ],
    [
      'a URL as image source',
      change((p) => (p.root = [{ type: 'image', src: 'https://example.com/a.png' }])),
    ],
  ];

  it.each(SEMANTIC_ERRORS)('accepts %s in shape; only the validator refuses it', (_name, pack) => {
    expect(schemaAccepts(SCHEMA, SCHEMA, pack)).toBe(true);
    expect(validateStylePack(pack, ['style.json']).ok).toBe(false);
  });

  it('takes the same text lengths as the validator for a text that wraps', () => {
    const textPack = (text: string, wrap: boolean) =>
      change(
        (p) => (p.root = [{ type: 'text', text, width: 100, ...(wrap ? { wrap: true } : {}) }]),
      );
    // 2,000 fixed characters of a wrapped text: both take it.
    const long = textPack('x'.repeat(2000), true);
    expect(schemaAccepts(SCHEMA, SCHEMA, long)).toBe(true);
    expect(validateStylePack(long, ['style.json']).ok).toBe(true);
    // The schema has no way to count a text's fixed characters (an expression in it may be
    // longer), so what is over the limit is the validator's to refuse.
    for (const [text, wrap] of [
      ['x'.repeat(2001), true],
      ['x'.repeat(201), false],
    ] as const) {
      expect(validateStylePack(textPack(text, wrap), ['style.json']).ok).toBe(false);
    }
  });
});

import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { schemaAccepts } from '../../../test-support/json-schema.ts';
import { copiedStyleName } from '../src/style-packs/copy-name.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { isOfferedIn } from '../src/styles/style-shape.ts';
import type { StyleDefinition } from '../src/styles/registry.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import {
  guideText,
  minimalCard,
  minimalStyle,
  mistakeRows,
  styleWithParts,
} from '../src/style-folders/guide.ts';
import { LOOK_ELEMENT_TYPES } from '../src/style-folders/names.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { layoutWarnings } from '../src/style-folders/layout-check.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import {
  builtinLookNames,
  builtinLookNamesForText,
} from '../src/layout-presets/builtin-layout-presets.ts';
import { styleJsonText } from '../src/style-folders/style-json-text.ts';
import { filesOfPack } from './style-pack-fixtures.ts';
import { newFolder } from '../src/style-folders/new-folder.ts';
import { LAYOUT_SCHEMA_TEXT, STYLE_SCHEMA_TEXT } from '../src/style-folders/schemas.ts';
import { VALUES_TEXT } from '../src/style-folders/values-text.ts';
import { formatAccuracy } from '../src/grades.ts';
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';

const STYLE_SCHEMA = JSON.parse(STYLE_SCHEMA_TEXT) as Record<string, unknown>;
const LAYOUT_SCHEMA = JSON.parse(LAYOUT_SCHEMA_TEXT) as Record<string, unknown>;

const OFFERED = BUILTIN_PACKS.filter(({ manifest }) => !('error' in newFolder(manifest.id)));

function text(files: Map<string, string>, name: string): string {
  const found = files.get(name);
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
}

describe('the folder a new look starts from', () => {
  for (const name of builtinLookNames()) {
    it(`${name}: every style in it is one the check accepts, and layout.json is read`, () => {
      const made = newFolder(name);
      if ('error' in made) throw new Error(made.error);
      expect(made.unheld).toEqual([]);
      const read = readLayoutFile(JSON.parse(text(made.files, 'layout.json')));
      expect(read.problems).toEqual([]);
      expect(
        schemaAccepts(LAYOUT_SCHEMA, LAYOUT_SCHEMA, JSON.parse(text(made.files, 'layout.json'))),
      ).toBe(true);
      for (const [file, content] of made.files) {
        if (!file.endsWith('/style.json')) continue;
        const manifest = JSON.parse(content) as Record<string, unknown>;
        const checked = validateStylePack(manifest, ['style.json'], { maxErrors: 1000 });
        expect(checked.ok ? [] : checked.errors, file).toEqual([]);
        expect(schemaAccepts(STYLE_SCHEMA, STYLE_SCHEMA, manifest), file).toBe(true);
        expect(String(manifest.id).startsWith('mine:'), file).toBe(true);
      }
    });
  }

  it('turns every built-in style that is a pack and offered into a style of the folder', () => {
    for (const { manifest } of OFFERED) {
      const made = newFolder(manifest.id);
      if ('error' in made) throw new Error(made.error);
      const json = JSON.parse(text(made.files, 'style.json')) as Record<string, unknown>;
      const checked = validateStylePack(json, filesOfPack(manifest), { maxErrors: 1000 });
      expect(checked.ok ? [] : checked.errors, manifest.id).toEqual([]);
    }
  });

  it('writes each point on one line and the rest a line for each value', () => {
    const long = 'x'.repeat(60);
    const value = {
      points: [
        [1, 2.5],
        ['var(--a) + 1', 'lerp(1, 2, var(--b))'],
      ],
      three: [1, 2, 3],
      one: [1],
      long: [long, long],
      nodes: [{ a: 1 }, { b: [] }],
    };
    const written = styleJsonText(value);
    expect(JSON.parse(written)).toEqual(value);
    expect(written).toBe(`{
  "points": [
    [1, 2.5],
    ["var(--a) + 1", "lerp(1, 2, var(--b))"]
  ],
  "three": [
    1,
    2,
    3
  ],
  "one": [
    1
  ],
  "long": [
    "${long}",
    "${long}"
  ],
  "nodes": [
    {
      "a": 1
    },
    {
      "b": []
    }
  ]
}
`);
  });

  it('lists the looks in the text of the guide and the help in one order', () => {
    const names =
      'arc, block, hairline, arcade, riso, visor, facet, stable-plus, showcase, no-hud, arc-vertical, ' +
      'block-vertical, hairline-vertical, arcade-vertical, riso-vertical, visor-vertical, ' +
      'facet-vertical';
    expect(builtinLookNamesForText().join(', ')).toBe(names);
    const list = names
      .split(', ')
      .map((name) => `\`${name}\``)
      .join(', ');
    expect(guideText('look')).toContain(`from a built-in look (${list})`);
  });

  it('starts a folder from a style of two plays too', () => {
    const made = newFolder('builtin:comparison.arc');
    if ('error' in made) throw new Error(made.error);
    expect(JSON.parse(text(made.files, 'style.json'))).toMatchObject({ type: 'comparison' });
  });

  it('gives no style that a video of one play lists from a style of two plays', () => {
    const inOne = (style: StyleDefinition, twoPlays = false): boolean =>
      isOfferedIn(BUILTIN_STYLES, style, { shape: style.orientation ?? 'horizontal', twoPlays });
    const ofTwo = BUILTIN_PACKS.map(({ manifest }) => BUILTIN_STYLES.get(manifest.id)!).filter(
      (style) => !inOne(style),
    );
    expect(ofTwo.map(({ id }) => id)).toEqual(
      expect.arrayContaining(['builtin:accuracy.arc-pair', 'builtin:comparison.arc']),
    );
    for (const { id } of ofTwo) {
      const made = newFolder(id);
      if ('error' in made) {
        expect(made.error, id).toContain('draws one of two plays');
        continue;
      }
      const own = JSON.parse(text(made.files, 'style.json')) as StylePackManifest;
      const style = packStyleDefinition(own, [], 'copy');
      expect(inOne(style), own.id).toBe(false);
      expect(inOne(style, true), own.id).toBe(true);
    }
  });

  it('says what is wrong with a start that does not exist', () => {
    const made = newFolder('nope');
    expect('error' in made && made.error).toContain('"nope" is not a built-in look (stable-plus');
  });

  it('names every schema by a path that leads to it from the file that names it', () => {
    const starts = [...builtinLookNames(), 'builtin:combo.arc'];
    for (const start of starts) {
      const made = newFolder(start);
      if ('error' in made) throw new Error(made.error);
      let named = 0;
      for (const [file, content] of made.files) {
        if (!file.endsWith('.json') || file.startsWith('schema/')) continue;
        const schema = (JSON.parse(content) as { $schema?: string }).$schema;
        expect(schema, file).toBeTypeOf('string');
        const resolved = posix.normalize(posix.join(posix.dirname(file), schema!));
        expect(made.files.has(resolved), `${start}: ${file} -> ${schema}`).toBe(true);
        named++;
      }
      expect(named).toBeGreaterThan(0);
    }
  });

  it('gives the look a name of its own and no description, which the check does not warn of', () => {
    for (const preset of BUILTIN_LAYOUT_PRESETS) {
      const made = newFolder(preset.id);
      if ('error' in made) throw new Error(made.error);
      const layout = JSON.parse(text(made.files, 'layout.json')) as {
        name: string;
        description: string;
      };
      expect(layout.name).toBe(`${preset.name} (copy)`);
      expect(layout.description).toBe('');
      const read = readLayoutFile(layout);
      expect(read.problems).toEqual([]);
      expect(layoutWarnings(read.layout!)).toEqual([]);
    }
  });

  it('names a style made from a built-in style after it with (copy), within the length a name may have', () => {
    const made = newFolder('builtin:score.small');
    if ('error' in made) throw new Error(made.error);
    const style = JSON.parse(text(made.files, 'style.json')) as { name: string; id: string };
    expect(style.name).toBe('Small text (copy)');
    expect(style.id).toBe('mine:score.small');
    // Every built-in style: a name of its own that fits, and the same read of it by the checks.
    for (const pack of OFFERED) {
      const each = newFolder(pack.manifest.id);
      if ('error' in each) throw new Error(each.error);
      const name = (JSON.parse(text(each.files, 'style.json')) as { name: string }).name;
      expect(name).toBe(copiedStyleName(pack.manifest.name));
      expect(name.length).toBeLessThanOrEqual(STYLE_PACK_LIMITS.nameChars);
    }
    expect(copiedStyleName('x'.repeat(80))).toHaveLength(STYLE_PACK_LIMITS.nameChars);
    expect(copiedStyleName('x'.repeat(80)).endsWith('x (copy)')).toBe(true);
    expect(copiedStyleName('')).toBe(' (copy)');
  });

  it('warns, without refusing, of a look named as a built-in look is', () => {
    const made = newFolder('arc');
    if ('error' in made) throw new Error(made.error);
    const layout = JSON.parse(text(made.files, 'layout.json')) as Record<string, unknown>;
    layout.name = ' arc ';
    const read = readLayoutFile(layout);
    expect(read.problems).toEqual([]);
    expect(layoutWarnings(read.layout!)).toEqual([
      {
        path: 'name',
        message:
          'is the name of the built-in look "Arc": the preset would be listed under the same name. Give the look a name of its own.',
      },
    ]);
  });

  it('carries the guide, the values and both schemas', () => {
    const made = newFolder('arc');
    if ('error' in made) throw new Error(made.error);
    expect([...made.files.keys()]).toEqual(
      expect.arrayContaining([
        'GUIDE.md',
        'VALUES.md',
        'schema/style.schema.json',
        'schema/layout.schema.json',
      ]),
    );
    expect(text(made.files, 'VALUES.md')).toBe(VALUES_TEXT);
  });
});

describe('the guide', () => {
  it('shows a style that passes the check, and answers for each mistake as the check does', () => {
    expect(validateStylePack(minimalStyle(), ['style.json']).ok).toBe(true);
    const guide = guideText('look');
    for (const row of mistakeRows()) expect(guide).toContain(row.says);
    expect(guide).toContain(JSON.stringify(minimalStyle(), null, 2));
  });

  it('shows a style with a picture and options that passes too, and every default place', () => {
    expect(validateStylePack(styleWithParts(), ['style.json', 'images/badge.png']).ok).toBe(true);
    const guide = guideText('look');
    expect(guide).toContain(JSON.stringify(styleWithParts(), null, 2));
    for (const type of LOOK_ELEMENT_TYPES) expect(guide).toContain(`| \`${type}\` |`);
  });

  it('tells how to pack, install and run the commands on both systems', () => {
    const guide = guideText('style');
    expect(guide).toContain('--style-pack');
    expect(guide).toContain('start /wait');
    expect(guide).toContain('xvfb-run');
    expect(guide).toContain('osu-replay-director.exe');
  });

  it('shows a card that passes the check, and the made-up data and the typing of "??" as the program has them', () => {
    expect(validateStylePack(minimalCard(), ['style.json']).ok).toBe(true);
    const guide = guideText('style');
    expect(guide).toContain(JSON.stringify(minimalCard(), null, 2));
    expect(guide).toContain('`uses "??" on number and text`');
    expect(guide).toContain('## The made-up data of the previews');
    expect(guide).toContain('| `beatmap.maxCombo` |');
    for (const name of ['order', 'boardSize', 'scoresFrom']) expect(guide).toContain(`\`${name}\``);
  });

  it('is about the kind of folder it is in', () => {
    expect(guideText('look')).toContain('layout.json');
    expect(guideText('style')).not.toContain('## layout.json');
  });
});

describe('the examples of VALUES.md', () => {
  /** The row of `name` in the part of VALUES.md under `heading` (up to the next heading). */
  function rowOf(heading: string, name: string): string {
    const from = VALUES_TEXT.indexOf(`\n${heading}\n`);
    expect(from, heading).toBeGreaterThanOrEqual(0);
    const rest = VALUES_TEXT.slice(from + heading.length + 2);
    const part = rest.slice(
      0,
      rest.search(/\n#{2,3} /) === -1 ? undefined : rest.search(/\n#{2,3} /),
    );
    const found = part.split('\n').find((line) => line.startsWith(`| \`${name}\` |`));
    if (found === undefined) throw new Error(`no ${name} under ${heading}`);
    return found;
  }

  it('shows the accuracy of a play and of a leaderboard row as the program writes them, without the percent sign', () => {
    const written = formatAccuracy(0.9876, 'stable');
    expect(written).toBe('98.76');
    for (const [heading, name] of [
      ['## Values', 'accuracy.text'],
      ['### `leaderboard.rows`', 'accuracy.text'],
      ['### `follow.rows`', 'accuracy.text'],
    ] as const) {
      const row = rowOf(heading, name);
      expect(row, heading).toContain(`(\`${written}\`;`);
      expect(row, heading).toContain('without the percent sign');
    }
  });

  it('shows the accuracy of a best score with the percent sign, as a scene has it', () => {
    const rows = sceneValues(SAMPLE_SCENE_DATA).get('online.topPlays') as Record<string, unknown>[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(String(row['accuracy.text'])).toMatch(/^\d+\.\d\d%$/);
    expect(rowOf('### `online.topPlays`', 'accuracy.text')).toContain(
      'with the percent sign (`98.76%`)',
    );
  });
});

import { describe, expect, it } from 'vitest';
import { schemaAccepts } from '../../../test-support/json-schema.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import {
  guideText,
  minimalStyle,
  mistakeRows,
  styleWithParts,
} from '../src/style-folders/guide.ts';
import { LOOK_ELEMENT_TYPES } from '../src/style-folders/names.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { builtinLookNames, newFolder } from '../src/style-folders/new-folder.ts';
import { LAYOUT_SCHEMA_TEXT, STYLE_SCHEMA_TEXT } from '../src/style-folders/schemas.ts';
import { VALUES_TEXT } from '../src/style-folders/values-text.ts';

const STYLE_SCHEMA = JSON.parse(STYLE_SCHEMA_TEXT) as Record<string, unknown>;
const LAYOUT_SCHEMA = JSON.parse(LAYOUT_SCHEMA_TEXT) as Record<string, unknown>;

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

  it('turns every built-in style that is a pack into a style of the folder', () => {
    for (const { manifest } of BUILTIN_PACKS) {
      const made = newFolder(manifest.id);
      if ('error' in made) throw new Error(made.error);
      const json = JSON.parse(text(made.files, 'style.json')) as Record<string, unknown>;
      const checked = validateStylePack(json, ['style.json'], { maxErrors: 1000 });
      expect(checked.ok ? [] : checked.errors, manifest.id).toEqual([]);
    }
  });

  it('says what is wrong with a start that does not exist', () => {
    const made = newFolder('nope');
    expect('error' in made && made.error).toContain('"nope" is not a built-in look (stable-plus');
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

  it('is about the kind of folder it is in', () => {
    expect(guideText('look')).toContain('layout.json');
    expect(guideText('style')).not.toContain('## layout.json');
  });
});

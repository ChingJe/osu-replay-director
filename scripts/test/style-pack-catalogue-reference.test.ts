import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ENDS,
  ENDS_INFO,
  EVENTS,
  OWN_VALUES,
  THEME_INFO,
} from '../../packages/core/src/style-packs/catalogue.ts';
import { VALUES } from '../../packages/core/src/style-packs/catalogue-values.ts';
import {
  LIST_FIELD_INFO,
  LIST_FIELDS,
} from '../../packages/core/src/style-packs/catalogue-lists.ts';
import { FUNCTIONS } from '../../packages/core/src/style-packs/catalogue-functions.ts';
import {
  STYLE_PACK_LIMIT_INFO,
  STYLE_PACK_LIMITS,
} from '../../packages/core/src/styles/style-pack-limits.ts';
import {
  SCENE_FIELD_NOTES,
  SCENE_FIELD_TYPES,
  SCENE_TEXT_INFO,
  SCENE_VALUE_INFO,
} from '../../packages/core/src/style-packs/scene-names.ts';
import { THUMBNAIL_VALUE_INFO } from '../../packages/core/src/style-packs/thumbnail-names.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../../packages/core/src/style-packs/types.ts';

const REFERENCE = fileURLToPath(
  new URL('../../docs/reference/style-pack-catalogue.md', import.meta.url),
);
const SITE_PAGE = fileURLToPath(
  new URL('../../site/reference/style-pack-catalogue.md', import.meta.url),
);
const FORMAT = fileURLToPath(new URL('../../site/reference/style-pack-format.md', import.meta.url));
const GENERATOR = fileURLToPath(new URL('../generate-catalogue-reference.mjs', import.meta.url));

function check(...args: string[]) {
  return spawnSync(process.execPath, [GENERATOR, '--check', ...args], {
    encoding: 'utf8',
    windowsHide: true,
  });
}

describe('the generated catalogue reference', () => {
  // A checkout with Windows line endings reads like any other.
  const text = readFileSync(REFERENCE, 'utf8').replace(/\r\n/g, '\n');

  it('is what the tables give (run `npm run generate:catalogue` after a change)', () => {
    const run = check();
    // Node may print a warning about running a `.ts` file; only the check's own verdict counts.
    expect(run.stderr).not.toContain('out of date');
    expect(run.status).toBe(0);
  });

  it('fails for a file that is out of date', () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'catalogue-reference-'));
    try {
      const stale = path.join(folder, 'reference.md');
      writeFileSync(stale, `${text}\nA hand-written line.\n`);
      const run = check('--file', stale);
      expect(run.status).toBe(1);
      expect(run.stderr).toContain('out of date');
      writeFileSync(stale, text);
      expect(check('--file', stale).status).toBe(0);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('names every value, list field, event, theme entry, function, scene and thumbnail value and limit', () => {
    const names = [
      ...Object.keys(VALUES),
      ...Object.values(LIST_FIELDS).flatMap((fields) => Object.keys(fields)),
      ...Object.keys(EVENTS),
      ...Object.values(EVENTS).flatMap((event) => Object.keys(event.fields)),
      ...Object.keys(THEME_INFO),
      ...Object.keys(FUNCTIONS).filter((name) => name !== 'stop'),
      ...Object.keys(SCENE_VALUE_INFO),
      ...Object.keys(SCENE_FIELD_TYPES),
      ...Object.keys(SCENE_TEXT_INFO),
      ...Object.keys(THUMBNAIL_VALUE_INFO),
      ...Object.keys(STYLE_PACK_LIMITS),
      // The names a pack reads that are not values of the play.
      ...Object.keys(OWN_VALUES),
      ...ENDS,
    ];
    for (const name of names) expect(text, name).toContain(`\`${name}`);
  });

  it('says what each of them is', () => {
    const notes = [
      ...Object.values(VALUES).map((info) => info.description),
      ...Object.values(LIST_FIELD_INFO).flatMap((fields) =>
        Object.values(fields).map((info) => info.description),
      ),
      ...Object.values(EVENTS).flatMap((event) => [
        event.description,
        ...Object.values(event.fieldInfo).map((info) => info.description),
      ]),
      ...Object.values(THEME_INFO).map((info) => info.description),
      ...Object.values(FUNCTIONS).map((info) => info.description),
      ...Object.values(SCENE_VALUE_INFO).map((info) => info.description),
      ...Object.values(SCENE_FIELD_NOTES).map((info) => info.description),
      ...Object.values(SCENE_TEXT_INFO).map((info) => info.description),
      ...Object.values(THUMBNAIL_VALUE_INFO).map((info) => info.description),
      ...Object.values(STYLE_PACK_LIMIT_INFO).map((info) => info.description),
      ...Object.values(OWN_VALUES).map((info) => info.description),
      ...Object.values(ENDS_INFO).map((info) => info.description),
    ];
    for (const note of notes) {
      expect(note.length, note).toBeGreaterThan(8);
      expect(text, note).toContain(note);
    }
  });

  it('says which format versions there are and what the newest added', () => {
    expect(STYLE_PACK_FORMAT_VERSION).toBe(6);
    expect(text).toContain('the pack is written for, from 1 to 6.');
    const added = text.split('\n').find((line) => line.startsWith('- Version 3 adds'));
    expect(added).toBeDefined();
    for (const name of [
      '`overflow`',
      '`textEdge`',
      '`fitSpacing`',
      '`endBefore`',
      '`slant`',
      '`plate`',
    ]) {
      expect(added, name).toContain(name);
    }
    const bins = text.split('\n').find((line) => line.startsWith('- Version 4 adds'));
    expect(bins).toContain('`hitError.bins`');
    const vertical = text.split('\n').find((line) => line.startsWith('- Version 5 adds'));
    expect(vertical).toContain('`orientation`');
    const sixth = text.split('\n').find((line) => line.startsWith('- Version 6 adds'));
    for (const name of ['`cursor.x`', '`cursor.y`', '`cursorSmooth()`', '`sqrt()`', '`atan2()`']) {
      expect(sixth, name).toContain(name);
    }
    for (const name of ['`k1.sinceDown`', '`k2.sinceDown`', '`k1.sinceUp`', '`k2.sinceUp`']) {
      expect(sixth, name).toContain(name);
    }
    for (const name of ['`player.flag`', '`token.flag`', '`under` of a parameter']) {
      expect(sixth, name).toContain(name);
    }
  });

  it('is told of in the guide to writing a pack, with the version that has it', () => {
    const page = readFileSync(FORMAT, 'utf8').replace(/\r\n/g, '\n');
    expect(page).toContain('Version 3 adds five properties of a text:');
    const item = page.split('\n- ').find((entry) => entry.startsWith('`fitSpacing`'));
    expect(item).toBeDefined();
    expect(item).toContain('letterSpacing');
    expect(item!.replace(/\s+/g, ' ')).toContain('cannot be used on a text that wraps');
    expect(page).toContain('Writing one of the five properties counts whatever its value');
  });

  it('is the page of the site too: the site includes this file and holds no copy of its own', () => {
    const page = readFileSync(SITE_PAGE, 'utf8').replace(/\r\n/g, '\n');
    const body = page.replace(/^---\n[\s\S]*?\n---\n/, '').trim();
    expect(body).toBe('<!--@include: ../../docs/reference/style-pack-catalogue.md-->');
  });

  it('describes transition() and since() like any other function', () => {
    expect(text).toContain('`transition(number, number, easing)`');
    expect(text).toContain('`since(text)`');
  });
});

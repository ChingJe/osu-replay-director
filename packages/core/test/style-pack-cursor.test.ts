import { describe, expect, it } from 'vitest';
import { parseExpression } from '../src/style-packs/expression.ts';
import { compileExpression } from '../src/style-packs/run/compile.ts';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { singlePreviewStyle } from '../src/style-folders/preview-styles.ts';
import { styleWarnings } from '../src/style-folders/style-warnings.ts';
import { CURSOR_SMOOTH_MS_PER_UNIT, STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import type { PackCursor } from '../src/style-packs/run/scope.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { packWith, textOf } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

const textPack = (version: number, text: string, change: Json = {}): Json => ({
  ...minimalPack(),
  formatVersion: version,
  root: [{ type: 'text', text, x: 0, y: 40, size: 40 }],
  ...change,
});

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

const V6 = { formatVersion: 6 };

/** A cursor at (0.25, -0.5) whose averages say what they were asked. */
const CURSOR: PackCursor = {
  x: 0.25,
  y: -0.5,
  smooth: (axis, ms) => (axis === 'x' ? ms / 1000 : -ms / 1000),
};

describe('the cursor and the functions that version 6 added', () => {
  it('is read by a pack that says version 6, and refused to one that says 5 with the version it needs', () => {
    const uses = [
      ['{fixed(cursor.x, 2)}', 'cursor.x'],
      ['{fixed(cursor.y, 2)}', 'cursor.y'],
      ["{fixed(cursorSmooth('x', 200), 2)}", 'cursorSmooth()'],
      ['{fixed(k1.sinceDown, 0)}', 'k1.sinceDown'],
      ['{fixed(k2.sinceUp, 0)}', 'k2.sinceUp'],
      ['{fixed(sqrt(4), 0)}', 'sqrt()'],
      ['{fixed(atan2(1, 1), 0)}', 'atan2()'],
    ];
    for (const [text, name] of uses) {
      expect(problems(textPack(6, text!)), name).toEqual([]);
      expect(problems(textPack(5, text!)), name).toEqual([
        `formatVersion: reads ${name}, which needs formatVersion 6 or later (this pack says 5)`,
      ]);
    }
  });

  it('asks for the history of the play when a key is timed', () => {
    const asks = (text: string) => {
      const result = validateStylePack(textPack(6, text), ['style.json']);
      return result.ok && compilePack(result.pack.manifest).needsPlay;
    };
    for (const name of ['k1.sinceDown', 'k2.sinceDown', 'k1.sinceUp', 'k2.sinceUp'])
      expect(asks(`{fixed(${name}, 0)}`), name).toBe(true);
    expect(asks('{k1.count}')).toBe(false);
  });

  it('gives the cursor of the frame, and no value without one', () => {
    expect(
      textOf(
        '{fixed(cursor.x, 2)} {fixed(cursor.y, 2)}',
        {
          values: { 'cursor.x': 0.25, 'cursor.y': -0.5 },
        },
        V6,
      ),
    ).toBe('0.25 -0.50');
    expect(textOf('{cursor.x ?? -9}', {}, V6)).toBe('-9');
    expect(
      textOf(
        "{fixed(cursorSmooth('x', 300), 2)} {fixed(cursorSmooth('y', 1s), 2)}",
        {
          cursor: CURSOR,
        },
        V6,
      ),
    ).toBe('0.30 -1.00');
    expect(textOf("{cursorSmooth('x', 300) ?? -9}", {}, V6)).toBe('-9');
  });

  it('works out a square root and an angle in degrees, with no value outside their domain', () => {
    expect(textOf('{fixed(sqrt(2.25), 2)}', {}, V6)).toBe('1.50');
    expect(textOf('{sqrt(-1) ?? -9}', {}, V6)).toBe('-9');
    expect(
      textOf('{fixed(atan2(1, 0), 0)} {fixed(atan2(-1, -1), 0)} {fixed(atan2(0, -1), 0)}', {}, V6),
    ).toBe('90 -135 180');
    expect(textOf('{atan2(0, 0) ?? -9}', {}, V6)).toBe('-9');
  });

  it('takes an axis and a length written out, of at most a second', () => {
    expect(problems(textPack(6, "{cursorSmooth('x', 1000)}"))).toEqual([]);
    expect(problems(textPack(6, "{cursorSmooth('y', 1s)}"))).toEqual([]);
    const refused = (text: string) => problems(textPack(6, `{${text}}`));
    expect(refused("cursorSmooth('x', 1001)")[0]).toContain(
      'calls cursorSmooth() with a length that is not a number of ms written out, above 0 and at most 1000',
    );
    for (const wrong of ['50%', '50px', '1em', '90deg']) {
      expect(refused(`cursorSmooth('x', ${wrong})`)[0], wrong).toContain('a number of ms');
    }
    expect(refused("cursorSmooth('x', 0)")[0]).toContain('above 0 and at most 1000');
    expect(refused("cursorSmooth('x', 100 + 100)")[0]).toContain('above 0 and at most 1000');
    expect(refused("cursorSmooth('x', combo)")[0]).toContain('above 0 and at most 1000');
    expect(refused("cursorSmooth('z', 100)")[0]).toContain(
      "calls cursorSmooth() with an axis that is not 'x' or 'y' written out",
    );
    expect(refused('cursorSmooth(player.name, 100)')[0]).toContain("not 'x' or 'y' written out");
    expect(refused("cursorSmooth('x')")[0]).toContain('calls cursorSmooth() with 1 arguments');
    const shown = {
      key: 'shown',
      kind: 'boolean',
      label: 'Shown',
      default: true,
      enabledIf: "cursorSmooth('x', 100) > 0",
    };
    expect(problems(textPack(6, '{combo}', { params: [shown] }))).toContainEqual(
      expect.stringContaining('calls cursorSmooth(), which is not available here'),
    );
  });

  it('is not open to a card or a thumbnail, which show no cursor', () => {
    const card = (text: string): Json => ({
      ...(scenePackManifest('results') as Json),
      ...V6,
      root: [{ type: 'text', text, x: 0, y: 0, size: 20 }],
    });
    expect(problems(card('{cursor.x}'))[0]).toContain(
      '"cursor.x" is a value of the play, not of a scene',
    );
    expect(problems(card("{cursorSmooth('x', 100)}"))[0]).toContain(
      'calls cursorSmooth(), which follows the cursor of the play, not of a scene',
    );
    const thumbnail = (text: string): Json => ({
      ...textPack(6, text),
      id: 'test:thumbnail.plain',
      type: 'thumbnail',
      box: { width: 1280, height: 720, resize: 'scale' },
      place: { x: 0, y: 0 },
    });
    expect(problems(thumbnail('{cursor.y}'))[0]).toContain(
      '"cursor.y" is a value of the play, not of a thumbnail',
    );
    expect(problems(thumbnail("{cursorSmooth('y', 100)}"))[0]).toContain(
      'calls cursorSmooth(), but a thumbnail is a still picture with no time',
    );
  });

  it('counts towards the work of the frame by the length it averages, with a cursor to average', () => {
    const workOf = (source: string, cursor: PackCursor | null) => {
      const scope = new FrameScope(new Map());
      scope.cursor = cursor;
      compileExpression(parseExpression(source))(scope);
      return scope.work;
    };
    expect(CURSOR_SMOOTH_MS_PER_UNIT).toBe(8);
    expect(workOf("cursorSmooth('x', 1000)", CURSOR)).toBe(125);
    expect(workOf("cursorSmooth('y', 20)", CURSOR)).toBe(3);
    expect(workOf("cursorSmooth('x', 1000) + cursorSmooth('x', 1000)", CURSOR)).toBe(250);
    expect(workOf("cursorSmooth('x', 1000)", null)).toBe(0);
    const heavy = packWith({
      ...V6,
      root: [
        {
          type: 'repeat',
          count: 200,
          max: 200,
          item: { type: 'text', text: `{${Array(9).fill("cursorSmooth('x', 1000)").join(' + ')}}` },
        },
      ],
    });
    const input = singlePreviewStyle({ manifest: heavy, needs: [], sha256: '0'.repeat(64) });
    expect(styleWarnings(input).map(({ message }) => message)).toContainEqual(
      expect.stringContaining(`more than ${STYLE_PACK_LIMITS.frameWork} units`),
    );
  });

  it('is told of by the program of a pack that reads it, so that the others are given none', () => {
    const reads = (text: string) =>
      compilePack(packWith({ ...V6, root: [{ type: 'text', text }] })).readsCursor;
    expect(reads("{fixed(cursorSmooth('x', 100), 2)}")).toBe(true);
    expect(reads('{fixed(cursor.y, 2)}')).toBe(true);
    expect(reads('{fixed(sqrt(combo), 2)}')).toBe(false);
  });
});

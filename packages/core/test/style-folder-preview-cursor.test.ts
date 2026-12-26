import { describe, expect, it } from 'vitest';
import { cursorAt } from '../src/edit/cursor-path.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { PREVIEW_CURSOR, TIME, cursorPathFrom } from '../src/style-folders/hud-states.ts';
import { hudCursor } from '../src/style-folders/look-request.ts';
import type { HudRequest } from '../src/style-folders/look-request.ts';
import { previewCases } from '../src/style-folders/preview-cases.ts';
import { packWith } from './style-pack-run-fixtures.ts';

const PATH = cursorPathFrom(PREVIEW_CURSOR);

/** A pack that writes the cursor and its average over half a second. */
const cursorPack = (): StylePackManifest =>
  packWith({
    formatVersion: 6,
    root: [{ type: 'text', text: "{fixed(cursor.x, 2)} {fixed(cursorSmooth('x', 500), 2)}" }],
  });

const requestsOf = (manifest: StylePackManifest) =>
  previewCases(manifest, CLASSIC_THEME, {}).map((entry) => ({
    state: entry.state,
    request: entry.request as HudRequest,
  }));

describe('the cursor of the previews', () => {
  it('goes round a circle, stops, then shakes back and forth up to the moment of the states', () => {
    const xs = (from: number, to: number) =>
      Array.from({ length: 41 }, (_, i) => cursorAt(PATH, from + ((to - from) * i) / 40)!.x);
    const circle = xs(TIME - 3000, TIME - 1800);
    expect(Math.max(...circle) - Math.min(...circle)).toBeGreaterThan(0.8);
    expect(new Set(xs(TIME - 1700, TIME - 700)).size).toBe(1);
    const shake = Array.from({ length: 20 }, (_, i) => cursorAt(PATH, TIME - 600 + i * 30)!.x);
    expect(
      shake.filter((x, i) => i > 0 && Math.sign(x - 0.15) !== Math.sign(shake[i - 1]! - 0.15)),
    ).toHaveLength(19);
  });

  it('is in every request of a style that reads it, with a state for the circle and the stop', () => {
    const cases = requestsOf(cursorPack());
    expect(cases.map(({ state }) => state)).toEqual(
      expect.arrayContaining(['ordinary', 'cursor-circle', 'cursor-stop']),
    );
    for (const { state, request } of cases) {
      const cursor = hudCursor(request)!;
      expect([request.values['cursor.x'], request.values['cursor.y']], state).toEqual([
        cursor.x,
        cursor.y,
      ]);
    }
    const ordinary = cases.find(({ state }) => state === 'ordinary')!.request;
    const read = hudCursor(ordinary)!;
    expect(Math.abs(read.smooth('x', 1000) - read.x)).toBeGreaterThan(0.05);
  });

  it('adds the cursor states only to the built-in style that reads the cursor', () => {
    for (const { manifest } of BUILTIN_PACKS) {
      const states = previewCases(manifest, CLASSIC_THEME, {}).map((entry) => entry.state);
      expect(states.includes('cursor-circle'), manifest.id).toBe(manifest.type === 'character');
    }
  });
});

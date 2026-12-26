import { describe, expect, it } from 'vitest';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { sceneTimingOf } from '../src/style-packs/scene-timing.ts';
import type { SceneTiming, StylePackManifest } from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';

type Json = Record<string, unknown>;

const LEAVES = {
  key: 'leaves',
  kind: 'enum',
  label: 'Leaves',
  default: 'drop',
  choices: [
    { value: 'fade', label: 'Fade' },
    { value: 'drop', label: 'Drop' },
  ],
};

/** A card of a user with two ways out, at `version`. */
function pack(scene: Json, version = 6): Json {
  const base = scenePackManifest('results') as Json;
  return {
    ...base,
    formatVersion: version,
    params: [...(base.params as Json[]), LEAVES],
    scene: { natural: 4000, ...scene },
  };
}

const CHOSEN = {
  out: "var(--leaves) == 'fade' ? 400 : 700",
  fade: "var(--leaves) == 'fade'",
};

function problems(json: Json): string[] {
  const result = validateStylePack(json, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

function timingWith(json: Json, leaves?: string): { out: number; fade: boolean } {
  const manifest = json as unknown as StylePackManifest & { scene: SceneTiming };
  const options: Record<string, string> = leaves === undefined ? {} : { leaves };
  const { out, fade } = sceneTimingOf(manifest, paramValues(manifest, options, ARC_THEME));
  return { out, fade };
}

describe('the way out a scene pack says', () => {
  it('may follow a parameter, from version 6', () => {
    expect(problems(pack(CHOSEN))).toEqual([]);
    expect(timingWith(pack(CHOSEN), 'fade')).toEqual({ out: 400, fade: true });
    expect(timingWith(pack(CHOSEN), 'drop')).toEqual({ out: 700, fade: false });
    expect(timingWith(pack(CHOSEN))).toEqual({ out: 700, fade: false });
  });

  it('takes the pack’s default parameters when none are given', () => {
    const manifest = pack(CHOSEN) as unknown as StylePackManifest & { scene: SceneTiming };
    expect(sceneTimingOf(manifest)).toMatchObject({ out: 700, fade: false });
  });

  it('is a fade over 400 ms when the pack says nothing', () => {
    expect(timingWith(pack({}))).toEqual({ out: 400, fade: true });
    expect(timingWith(pack({ fade: false }))).toEqual({ out: 400, fade: false });
  });

  it('is held to 0 to 2000 ms, and takes the default for no number', () => {
    expect(timingWith(pack({ out: "var(--leaves) == 'drop' ? 9000 : 0" })).out).toBe(2000);
    expect(timingWith(pack({ out: "var(--leaves) == 'drop' ? -1 : 0" })).out).toBe(0);
    expect(timingWith(pack({ out: "var(--leaves) == 'drop' ? null : 0" })).out).toBe(400);
  });

  it('is refused in an earlier version', () => {
    expect(problems(pack({ fade: false }, 5))).toEqual([
      'scene.fade: needs formatVersion 6 or later (this pack says 5)',
    ]);
    expect(problems(pack({ out: CHOSEN.out }, 5))).toEqual([
      'scene.out: needs formatVersion 6 or later (this pack says 5)',
    ]);
    expect(problems(pack({ out: 700 }, 5))).toEqual([]);
  });

  it('reads the parameters only, and is of the right kind', () => {
    expect(problems(pack({ fade: 'scene.time > 0' }))).toEqual([
      expect.stringMatching(/^scene\.fade: .*only parameters/),
    ]);
    expect(problems(pack({ out: 'scene.length / 2' }))).toEqual([
      expect.stringMatching(/^scene\.out: .*only parameters/),
    ]);
    expect(problems(pack({ fade: 'var(--leaves)' }))).toEqual([
      expect.stringMatching(/^scene\.fade: is text, where boolean is wanted/),
    ]);
    expect(problems(pack({ fade: 1 }))).toEqual([
      'scene.fade: must be true or false or an expression',
    ]);
    expect(problems(pack({ out: 2001 }))).toEqual(['scene.out: must be a number from 0 to 2000']);
  });
});

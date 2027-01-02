// What an element shows once the play has stopped, as on a fail: an animation that the last miss
// started goes on to its end, as the numbers glide to theirs, and does not stop where it was.
import { describe, expect, it } from 'vitest';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { PACK_STATES, checkedPacks, paramsOf } from './set-pack-states.ts';
import { middle } from '../src/style-folders/hud-states.ts';
import { frameOf, playData, textOf } from './style-pack-run-fixtures.ts';

const AFTER_BREAK = PACK_STATES.find((state) => state.name === 'after-break')!;
/** The play stops here, 100 ms after the miss of the state: its animations are on their way. */
const STOP = AFTER_BREAK.time!;
/** Long after every animation of the miss. */
const LATER = STOP + 5000;

/** The packs with an animation an event starts, or that read how long ago an event was. */
const started = checkedPacks().filter(({ manifest }) => {
  const written = JSON.stringify(manifest);
  return /"on":"/u.test(written) || written.includes('since(');
});

/** The frame at `time`, the play having stopped at `STOP`, its glides at `glideTime`. */
function drawn(
  manifest: StylePackManifest,
  theme: Readonly<ComponentTheme>,
  time: number,
  glideTime?: number,
): FrameNode[] {
  return frameOf(manifest, {
    values: { ...middle(), ...AFTER_BREAK.values, time: STOP, beatmapTime: STOP },
    params: paramsOf(manifest, theme, AFTER_BREAK),
    theme: themeValues(theme),
    time,
    ...(glideTime === undefined ? {} : { glideTime }),
    play: new PackPlayData(1, new Map(Object.entries(AFTER_BREAK.events!)), new Map(), STOP),
  });
}

it('finds the packs whose animations events start', () => {
  expect(started.map(({ manifest }) => manifest.id)).toContain('builtin:health.avatar');
  expect(started.length).toBeGreaterThan(8);
});

it('counts since() to where the glides are once the play has stopped', () => {
  const play = playData(AFTER_BREAK.events, {}, 1.5);
  const at = (time: number, glideTime?: number): string | null =>
    textOf('{since(combo.break)}', {
      time,
      ...(glideTime === undefined ? {} : { glideTime }),
      play,
    });
  expect(at(STOP, LATER)).toBe(at(LATER));
  expect(at(STOP, LATER)).not.toBe(at(STOP));
});

it('keeps since() finite and in order on a result, whose glides are all over', () => {
  const play = playData({ ...AFTER_BREAK.events, miss: [{ time: STOP - 300, data: {} }] });
  const miss = play.since('miss', STOP, Number.POSITIVE_INFINITY)!;
  const broken = play.since('combo.break', STOP, Number.POSITIVE_INFINITY)!;
  expect(Number.isFinite(miss)).toBe(true);
  expect(broken).toBeGreaterThan(LATER - STOP);
  expect(miss - broken).toBeCloseTo(200);
});

describe.each(started.map((pack) => [pack.manifest.id, pack] as const))('%s', (_, pack) => {
  it('ends the animations of the last miss once the play has stopped', () => {
    const { manifest, theme } = pack;
    expect(drawn(manifest, theme, STOP, LATER)).toEqual(drawn(manifest, theme, LATER));
  });
});

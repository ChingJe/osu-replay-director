/**
 * The input rebuilt for stable's automation mods (`assistedFrames`), frame
 * by frame: when Relax presses and lets go, and which replays are rebuilt
 * at all.
 */
import { describe, expect, it } from 'vitest';
import { osuFile } from '../../../test-support/osu-file.ts';
import type { OsuFileOptions } from '../../../test-support/osu-file.ts';
import { assistedFrames } from '../src/assist/assist.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import type { GameFrame } from '../src/game/types.ts';
import { processBeatmap } from '../src/objects/process.ts';
import { createRules } from '../src/rules/create.ts';
import type { Vec2 } from '../src/types.ts';
import { applied } from './mods.ts';

const CIRCLE = { hitObjects: ['100,100,1000,1,0'] };
const AWAY: Vec2 = { x: 500, y: 380 };
const ON: Vec2 = { x: 100, y: 100 };

function setup(map: OsuFileOptions, ...mods: string[]) {
  const rules = createRules({ client: 'stable', mods: applied(...mods) });
  const beatmap = processBeatmap(parseBeatmap(osuFile(map), rules.client), { mods: rules.mods });
  return { rules, beatmap };
}

/** Frames every `step` ms in [from, to) at `position(time)`, no key held. */
function span(from: number, to: number, position: (time: number) => Vec2, step = 10): GameFrame[] {
  const frames: GameFrame[] = [];
  for (let time = from; time < to; time += step) {
    frames.push({ time, position: position(time), keys: [] });
  }
  return frames;
}

describe('Relax', () => {
  it('presses the right key first and lets go 50 ms after the last change', () => {
    const { rules, beatmap } = setup(CIRCLE, 'RX');
    // On the circle from 990 (within 12 ms of its time), away from 1020.
    const frames = span(900, 1200, (time) => (time >= 990 && time < 1020 ? ON : AWAY));
    const relaxed = assistedFrames(frames, beatmap, rules, 'stable');
    const keysAt = (time: number) => relaxed.find((frame) => frame.time === time)?.keys;
    expect(keysAt(980)).toEqual([]);
    expect(keysAt(990)).toEqual(['right']);
    // Released at the first frame more than 50 ms after the press.
    expect(keysAt(1040)).toEqual(['right']);
    expect(keysAt(1050)).toEqual([]);
  });

  it('alternates the keys from one click to the next', () => {
    const map = { hitObjects: ['100,100,1000,1,0', '300,100,1300,1,0'] };
    const { rules, beatmap } = setup(map, 'RX');
    const frames = span(900, 1500, (time) =>
      time >= 990 && time < 1100 ? ON : time >= 1290 && time < 1400 ? { x: 300, y: 100 } : AWAY,
    );
    const relaxed = assistedFrames(frames, beatmap, rules, 'stable');
    const keysAt = (time: number) => relaxed.find((frame) => frame.time === time)?.keys;
    expect(keysAt(990)).toEqual(['right']);
    expect(keysAt(1290)).toEqual(['left']);
  });

  it('keeps a key held while the cursor is in the follow area of a tracked slider', () => {
    // 1250 ms long (0.28 px/ms); radius 36.48, follow area 2.4 radii.
    const map = { hitObjects: ['100,100,1000,2,0,L|450:100,1,350'] };
    const { rules, beatmap } = setup(map, 'RX');
    // On the ball until 1100, then two radii below it: outside the ball, inside the follow area.
    const ball = (time: number): Vec2 => ({ x: 100 + 0.28 * Math.max(0, time - 1000), y: 100 });
    const frames = span(980, 2300, (time) => {
      const at = ball(time);
      return time < 1100 ? at : { x: at.x, y: at.y + 2 * 36.48 };
    });
    const relaxed = assistedFrames(frames, beatmap, rules, 'stable');
    const released = relaxed.filter(
      (frame) => frame.time >= 1000 && frame.time < 2250 && frame.keys.length === 0,
    );
    expect(released.map((frame) => frame.time)).toEqual([]);
  });
});

describe('the replays rebuilt', () => {
  it("leaves lazer's Relax and Autopilot replays as they are recorded", () => {
    const frames = span(900, 1200, (time) => (time >= 990 && time < 1020 ? ON : AWAY));
    for (const mod of ['RX', 'AP']) {
      const { rules, beatmap } = setup(CIRCLE, mod);
      expect(assistedFrames(frames, beatmap, rules, 'lazer'), mod).toEqual(frames);
      expect(assistedFrames(frames, beatmap, rules, 'stable'), mod).not.toEqual(frames);
    }
  });
});

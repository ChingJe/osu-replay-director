import { describe, expect, it } from 'vitest';
import { osrFile } from '../../../test-support/osr.ts';
import { playFrames } from '../src/game/playback.ts';
import { REPLAY_SOURCES, replayFrames } from '../src/replay/frames.ts';
import { parseOsr } from '../src/replay/osr.ts';
import { judgements, makeGame } from './game-helpers.ts';
import {
  LegacyMod,
  legacyBitsFromMods,
  modsFromApiMods,
  modsFromLegacyBits,
} from '../src/replay/legacy-mods.ts';
import type { ReplayFrame } from '../src/replay/types.ts';

const { left, right } = REPLAY_SOURCES;

const at = (time: number, buttons: number): ReplayFrame => ({ time, x: time, y: -time, buttons });

describe('replayFrames', () => {
  it('turns every frame into a frame with its position and held sources', () => {
    const frames = replayFrames({ frames: [at(0, 0), at(5, 0), at(5, 0)] });
    expect(frames).toEqual([
      { time: 0, position: { x: 0, y: -0 }, keys: [] },
      { time: 5, position: { x: 5, y: -5 }, keys: [] },
      { time: 5, position: { x: 5, y: -5 }, keys: [] },
    ]);
  });

  it('holds left for M1 or K1 and right for M2 or K2; smoke is not a source', () => {
    const keysOf = (buttons: number) => replayFrames({ frames: [at(0, buttons)] })[0]!.keys;
    expect(keysOf(1)).toEqual([left]);
    expect(keysOf(5)).toEqual([left]); // K1 sets M1 as well
    expect(keysOf(4)).toEqual([left]);
    expect(keysOf(2)).toEqual([right]);
    expect(keysOf(10)).toEqual([right]);
    expect(keysOf(8)).toEqual([right]);
    expect(keysOf(16)).toEqual([]);
    // Both going down at once: left first.
    expect(keysOf(31)).toEqual([left, right]);
  });

  it('keeps the order in which held sources went down', () => {
    const keys = replayFrames({ frames: [at(0, 2), at(10, 3), at(20, 1), at(30, 3)] }).map(
      (frame) => frame.keys,
    );
    expect(keys).toEqual([[right], [right, left], [left], [left, right]]);
  });

  it('switching from K1 to M1 keeps the same source held', () => {
    const keys = replayFrames({ frames: [at(0, 5), at(10, 1), at(20, 4)] }).map((f) => f.keys);
    expect(keys).toEqual([[left], [left], [left]]);
  });

  it('plays a frame that comes back in time at the latest time, keeping its own for its clicks', () => {
    const frames = replayFrames({
      frames: [at(100, 0), at(150, 0), at(120, 1), at(130, 1), at(160, 1)],
    });
    expect(frames.map((f) => [f.time, f.recordedTime])).toEqual([
      [100, undefined],
      [150, undefined],
      [150, 120],
      [150, 130],
      [160, undefined],
    ]);
    // A key is new in the frame where the frame before it in the file did not hold it.
    expect(frames.map((f) => f.keys)).toEqual([[], [], [left], [left], [left]]);
  });

  it('adds a time offset', () => {
    expect(replayFrames({ frames: [at(-10, 0), at(0, 1)] }, 24).map((f) => f.time)).toEqual([
      14, 24,
    ]);
  });
});

describe('playing a replay', () => {
  it('judges a written and parsed replay like the frames it was made of', () => {
    // A circle at 1000 and a slider from 1500 to 2500 along y = 100.
    const map = { hitObjects: ['256,192,1000,1,0', '100,100,1500,2,0,L|380:100,1,280'] };
    const recorded: ReplayFrame[] = [{ time: 900, x: 256, y: 192, buttons: 0 }];
    // K1 on the circle (stable sets M1 with it), released after 30 ms.
    recorded.push({ time: 1000, x: 256, y: 192, buttons: 5 });
    recorded.push({ time: 1030, x: 256, y: 192, buttons: 0 });
    // M2 on the slider head, held while following the ball every 16 ms
    // (positions are single-precision floats in a replay).
    for (let time = 1500; time <= 2520; time += 16) {
      recorded.push({
        time,
        x: Math.fround(100 + 0.28 * Math.min(time - 1500, 1000)),
        y: 100,
        buttons: 2,
      });
    }
    recorded.push({ time: 2600, x: 380, y: 100, buttons: 0 });

    const replay = parseOsr(osrFile({ frames: recorded, stableStartFrames: { skipTo: 500 } }));
    expect(replay.frames).toEqual(recorded);
    const game = makeGame(map);
    const events = playFrames(game, replayFrames(replay));
    expect(judgements(events).map((event) => event.result)).toEqual([300, 300]);
    expect(game.maxCombo).toBe(game.beatmap.maxCombo);
  });
});

describe('stable mod bits', () => {
  it('converts bits to mods as lazer does', () => {
    const acronyms = (bits: number) => modsFromLegacyBits(bits).map((mod) => mod.acronym);
    expect(acronyms(0)).toEqual([]);
    // HD | HR | DT | NC: Nightcore always carries DT's bit.
    expect(acronyms(600)).toEqual(['HD', 'HR', 'NC']);
    // HD | HR | SD | DT | NC | PF.
    expect(acronyms(17016)).toEqual(['HD', 'HR', 'NC', 'PF']);
    expect(acronyms(LegacyMod.Cinema | LegacyMod.Autoplay)).toEqual(['CN']);
    expect(acronyms(LegacyMod.Autoplay)).toEqual(['AT']);
    expect(
      acronyms(
        LegacyMod.NoFail |
          LegacyMod.Easy |
          LegacyMod.TouchDevice |
          LegacyMod.HalfTime |
          LegacyMod.Flashlight |
          LegacyMod.SpunOut |
          LegacyMod.Relax |
          LegacyMod.Autopilot |
          LegacyMod.ScoreV2,
      ),
    ).toEqual(['NF', 'EZ', 'TD', 'RX', 'HT', 'FL', 'SO', 'AP', 'SV2']);
    // Bits of other modes (mania's 4K, Random) are ignored.
    expect(acronyms((1 << 15) | (1 << 21))).toEqual([]);
  });

  it('converts mods to bits as lazer writes them', () => {
    const bitsOf = (...acronyms: string[]) =>
      legacyBitsFromMods(acronyms.map((acronym) => ({ acronym })));
    expect(bitsOf('HD', 'HR', 'NC')).toBe(600);
    expect(bitsOf('hd', 'hr', 'nc', 'pf')).toBe(17016);
    expect(bitsOf('DC')).toBe(LegacyMod.HalfTime);
    expect(bitsOf('CN')).toBe(LegacyMod.Cinema | LegacyMod.Autoplay);
    expect(bitsOf('CL', 'DA', 'MR')).toBe(0);
  });

  it('round-trips every mod stable has', () => {
    for (const [, bit] of Object.entries(LegacyMod)) {
      const mods = modsFromLegacyBits(bit);
      expect(modsFromLegacyBits(legacyBitsFromMods(mods))).toEqual(mods);
    }
  });
});

describe('lazer mods', () => {
  it('reads acronyms and settings, upper-casing the acronyms', () => {
    expect(
      modsFromApiMods([
        { acronym: 'dt', settings: { speed_change: 1.3, adjust_pitch: true } },
        { acronym: 'HD' },
        { acronym: 'DA', settings: { approach_rate: 9.5, extended_limits: false, x: null } },
      ]),
    ).toEqual([
      { acronym: 'HD' },
      { acronym: 'DT', settings: { speed_change: 1.3, adjust_pitch: true } },
      { acronym: 'DA', settings: { approach_rate: 9.5, extended_limits: false } },
    ]);
  });

  it('ignores entries that are not mods', () => {
    expect(modsFromApiMods(null)).toEqual([]);
    expect(modsFromApiMods([1, null, {}, { acronym: '' }, { acronym: 'SD' }])).toEqual([
      { acronym: 'SD' },
    ]);
  });
});

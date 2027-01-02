/** The characters over whole real plays (local data): the pen or the mouse, the keys, the hands and both arms. */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { stableBeatmapIndex } from '../../../test-support/osu-songs.ts';
import { framesFromInputs } from '../src/game/frames.ts';
import { generateAutoInputs } from '../src/auto/auto.ts';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { cursorPathOf } from '../src/edit/cursor-path.ts';
import { pathCursorAt } from '../src/edit/cursor-reading.ts';
import type { GameFrame } from '../src/game/types.ts';
import { keyStateAt } from '../src/hud/hud-values.ts';
import { autoKeyFrames, keyOverlayFrames, recordKeys } from '../src/hud/key-record.ts';
import type { KeyFrame, KeyRecord } from '../src/hud/key-record.ts';
import type { PlayRecord } from '../src/hud/play-record.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { replayFrames } from '../src/replay/frames.ts';
import { parseOsr } from '../src/replay/osr.ts';
import { devicePlane } from '../src/style-packs/builtin/character/desk.ts';
import { HORNS_DESK } from '../src/style-packs/builtin/character/horns-desk.ts';
import { FORE, UPPER } from '../src/style-packs/builtin/character/horns-motion.ts';
import { CHARACTER_HORNS } from '../src/style-packs/builtin/character/horns.ts';
import { INK_DESK } from '../src/style-packs/builtin/character/ink-desk.ts';
import { elbowOf } from '../src/style-packs/builtin/character/ink-outline.ts';
import { CHARACTER_INK } from '../src/style-packs/builtin/character/ink.ts';
import type { DeskLayout } from '../src/style-packs/builtin/character/projection.ts';
import { PackBeatmap } from '../src/style-packs/run/beatmap-facts.ts';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { buildPackPlayData } from '../src/style-packs/run/play-data.ts';
import type { PackPlayData } from '../src/style-packs/run/play-data.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { FrameInput } from './style-pack-run-fixtures.ts';
import { byId, inputOf, node, tipOf } from './character-ink-fixtures.ts';
import { framesOf, programOf } from './style-pack-run-fixtures.ts';

const TIMEOUT = 900_000;
/** How many replays of each client are looked at. */
const SAMPLE = { stable: 2, lazer: 2 };
const RATES = [1, 1.5] as const;
/** Real ms of a play that are drawn whole; the rest is worked out from its numbers only. */
const DRAWN_MS = 5_000;
/** The farthest a hand may move on a frame on which no key goes down (see the tests of the motion). */
const FARTHEST = 18;

const DEVICES = ['tablet', 'mouse'] as const;
type Device = (typeof DEVICES)[number];
type Arm = 'p' | 'k';
type Read = (variable: string) => number;

interface Character {
  readonly name: string;
  readonly pack: StylePackManifest;
  readonly desk: DeskLayout;
  /** How long both bones are. */
  readonly bones: readonly [upper: number, fore: number];
  /** The bones as they are on a frame, and how far the elbow is beside the line from shoulder to hand. */
  armOf(arm: Arm, read: Read): { readonly bones: readonly number[]; readonly elbow: number };
}

const INK: Character = {
  name: 'Ink',
  pack: {
    ...CHARACTER_INK,
    vars: { ...CHARACTER_INK.vars, pElbow: elbowOf('p'), kElbow: elbowOf('k') },
  },
  desk: INK_DESK,
  bones: [200, 200],
  armOf(arm, read) {
    const elbow = read(`${arm}Elbow`);
    const bone = Math.hypot(read(`${arm}Dx`) / 2, read(`${arm}Dy`) / 2, elbow);
    return { bones: [bone, bone], elbow };
  },
};

const HORNS: Character = {
  name: 'Horns',
  pack: CHARACTER_HORNS,
  desk: HORNS_DESK,
  bones: [UPPER, FORE],
  armOf(arm, read) {
    const own = (variable: string) => read(`${arm}${variable}`);
    const fore = [FORE * own('Vx'), FORE * own('Vy')] as const;
    const whole = [own('Xx') * own('L'), own('Xy') * own('L')] as const;
    const upper = [whole[0] - fore[0], whole[1] - fore[1]] as const;
    return {
      bones: [Math.hypot(...upper), Math.hypot(...fore)],
      elbow: (whole[0] * upper[1] - whole[1] * upper[0]) / Math.hypot(...whole),
    };
  },
};

interface Play {
  readonly name: string;
  readonly client: 'stable' | 'lazer';
  readonly frames: readonly GameFrame[];
  readonly keyFrames: readonly KeyFrame[];
  readonly beatmap: ProcessedBeatmap;
}

const EMPTY_RECORD = {
  hits: [],
  counts: [],
  combos: [],
  scores: [],
  health: [],
  initialHealth: 1,
  accuracy: [],
  initialAccuracy: 1,
};

function historyOf(play: Play, keys: KeyRecord, clockRate: number): PackPlayData {
  return buildPackPlayData({
    record: { ...EMPTY_RECORD, clockRate } as unknown as PlayRecord,
    keys,
    beatmap: new PackBeatmap(play.beatmap),
    events: [],
  });
}

/** The place on the desk of the cursor at `time`, from a plain walk over the recorded frames. */
function walkedTip(
  frames: readonly GameFrame[],
  time: number,
  desk: DeskLayout,
  device: Device,
): readonly [number, number] {
  let before = frames[0]!;
  let after = before;
  for (const frame of frames) {
    if (frame.position === null) continue;
    after = frame;
    if (frame.time > time) break;
    before = frame;
  }
  const span = after.time - before.time;
  const part = span > 0 ? Math.min(1, Math.max(0, (time - before.time) / span)) : 0;
  const on = (axis: 'x' | 'y', size: number) => {
    const [a, b] = [before, after].map(({ position }) =>
      Math.min(1, Math.max(0, position![axis] / size)),
    );
    return a! + (b! - a!) * part;
  };
  return tipOf(on('x', 512), on('y', 384), devicePlane(desk, device));
}

/** What the frames of `play` are drawn from, 60 a second of the video. */
function framesOfPlay(play: Play, clockRate: number) {
  const placed = play.frames.filter(({ position }) => position !== null);
  const cursorPath = cursorPathOf(play.frames);
  const [start, end] = [placed[0]!.time, placed.at(-1)!.time];
  const keys = recordKeys(play.keyFrames, play.beatmap, { client: play.client, endTime: end });
  const history = historyOf(play, keys, clockRate);
  const inputAt = (time: number, pack: StylePackManifest, device: Device): FrameInput => {
    const cursor = pathCursorAt(cursorPath, time)!;
    const { down } = keyStateAt(keys, time);
    const values = Object.fromEntries(
      ([1, 2] as const).flatMap((key) => [
        [`k${key}.pressed`, down[key - 1]!],
        [`k${key}.sinceDown`, history.since(`k${key}.down`, time)],
        [`k${key}.sinceUp`, history.since(`k${key}.up`, time)],
      ]),
    );
    const stance = { time, cursor: [cursor.x, cursor.y], params: { device } } as const;
    const input = inputOf({ ...stance, labels: keys.labels }, history, pack);
    return { ...input, cursor, values: { ...input.values, ...values, time: time / clockRate } };
  };
  const times: number[] = [];
  for (let time = start; time < end; time += (1000 / 60) * clockRate) times.push(time);
  const shown = times.filter((time) => time < start + DRAWN_MS * clockRate);
  return { placed, keys, history, inputAt, times, shown };
}

function check(
  character: Character,
  device: Device,
  play: ReturnType<typeof framesOfPlay>,
  name: string,
): void {
  const { pack, desk, bones, armOf } = character;
  const { placed, keys, history, inputAt, times, shown } = play;
  const at = (what: string) => `${what} of ${character.name} with the ${device}, ${name}`;
  const inputs = shown.map((time) => inputAt(time, pack, device));
  const clicks = device === 'mouse' && keys.labels[0] === 'M1';
  framesOf(pack, inputs).forEach((nodes, i) => {
    const time = shown[i]!;
    const held = node(nodes, device === 'mouse' ? 'mouse' : 'pen');
    const [x, y] = walkedTip(placed, time, desk, device);
    expect(Math.hypot(held.x - x, held.y - y), at(`the place at ${time}`)).toBeLessThan(0.05);
    const ids = byId(nodes);
    const { down } = keyStateAt(keys, time);
    const drawn = (what: string) => [1, 2].map((key) => ids.has(`${what}-${key}-down`));
    const none = [false, false];
    expect(drawn('key'), at(`the keys at ${time}`)).toEqual(clicks ? none : [...down]);
    expect(drawn('mouse-button'), at(`the buttons at ${time}`)).toEqual(clicks ? [...down] : none);
  });

  const scope = new FrameScope(programOf(pack).vars);
  scope.box = pack.box;
  let last: { x: number; y: number; time: number } | null = null;
  let farthest = 0;
  let stretched = 0;
  const elbows = { p: [Infinity, -Infinity], k: [Infinity, -Infinity] };
  for (const time of times) {
    const input = inputAt(time, pack, device);
    scope.values = new Map(Object.entries(input.values!));
    scope.params = new Map(Object.entries(input.params!));
    scope.time = time;
    scope.play = history;
    scope.cursor = input.cursor!;
    scope.beginFrame();
    const read: Read = (variable) => scope.variable(variable) as number;
    for (const arm of ['p', 'k'] as const) {
      const found = armOf(arm, read);
      found.bones.forEach((length, i) => {
        stretched = Math.max(stretched, Math.abs(length - bones[i]!));
      });
      const [low, high] = elbows[arm];
      elbows[arm] = [Math.min(low!, found.elbow), Math.max(high!, found.elbow)];
    }
    const hand = { x: read('kHx'), y: read('kHy'), time };
    const from = last?.time ?? time;
    const pressed = [1, 2].some((key) => {
      const pressedAt = history.lastEvent(`k${key}.down`, time)?.time;
      return pressedAt !== undefined && pressedAt > from;
    });
    if (last !== null && !pressed)
      farthest = Math.max(farthest, Math.hypot(hand.x - last.x, hand.y - last.y));
    last = hand;
  }
  expect(farthest, at('the hand over the keys')).toBeLessThan(FARTHEST);
  expect(stretched, at('a bone')).toBeLessThan(0.01);
  for (const [low, high] of Object.values(elbows))
    expect(low! * high!, at(`an elbow from ${low} to ${high}`)).toBeGreaterThan(0);
}

describeWithLocalData(
  'the characters over real plays (local data)',
  [LOCAL_FILES.osuPaths, LOCAL_FILES.replaySetR1],
  () => {
    it(
      'holds the pen or the mouse at the cursor and the keys the play holds, with no jump, no stretched arm and no elbow that changes sides',
      () => {
        const beatmaps = stableBeatmapIndex(localPath(LOCAL_FILES.osuPaths));
        const folder = localPath(LOCAL_FILES.replaySetR1);
        const taken = { stable: 0, lazer: 0 };
        const plays: Play[] = [];
        for (const file of readdirSync(folder).sort()) {
          if (taken.stable >= SAMPLE.stable && taken.lazer >= SAMPLE.lazer) break;
          if (!file.endsWith('.osr')) continue;
          const replay = parseOsr(readFileSync(path.join(folder, file)));
          const map = replay.beatmapMd5 ? beatmaps.get(replay.beatmapMd5) : undefined;
          if (map === undefined || taken[replay.client] >= SAMPLE[replay.client]) continue;
          const parsed = parseBeatmap(readFileSync(map, 'utf8'), replay.client);
          const beatmap = processBeatmap(parsed, { mods: replay.mods });
          const frames = replayFrames(replay, beatmap.timeOffset);
          if (frames.length < 1000) continue;
          const name = `${replay.client} play ${++taken[replay.client]}`;
          const { timeOffset } = beatmap;
          const keyFrames = keyOverlayFrames(replay, frames, {
            timeOffset,
            showAssistClicks: false,
          });
          plays.push({ name, client: replay.client, frames, keyFrames, beatmap });
        }
        expect(taken).toEqual(SAMPLE);
        const { beatmap } = plays[0]!;
        const frames = framesFromInputs(generateAutoInputs(beatmap));
        const keyFrames = autoKeyFrames(frames);
        plays.push({ name: 'Auto', client: 'stable', frames, keyFrames, beatmap });
        const typed = plays.find(({ client }) => client === 'stable')!;
        const clicked = typed.keyFrames.map(({ time, k1, k2, m1, m2 }): KeyFrame => {
          return { time, k1: false, k2: false, m1: k1 || m1, m2: k2 || m2 };
        });
        plays.push({ ...typed, name: 'stable play of clicks', keyFrames: clicked });
        for (const play of plays) {
          for (const rate of RATES) {
            const frames = framesOfPlay(play, rate);
            const { presses, labels } = frames.keys;
            expect(labels[0] === 'M1', play.name).toBe(play.name.endsWith('clicks'));
            expect(presses[0].length + presses[1].length, play.name).toBeGreaterThan(50);
            for (const character of [INK, HORNS])
              for (const device of DEVICES)
                check(character, device, frames, `${play.name}, ${rate}x`);
          }
        }
      },
      TIMEOUT,
    );
  },
);

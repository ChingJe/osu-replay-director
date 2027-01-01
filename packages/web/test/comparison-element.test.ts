/** The comparison on the screen: the pp of either play, gliding by the history of that play. */
import { BUILTIN_PACKS, BUILTIN_THEMES, PackPlayData } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { computeLayout } from '../src/render/layout.ts';
import { AssetMedia } from '../src/render/media/asset-media.ts';
import { PackElement } from '../src/render/pack/pack-element.ts';
import { packResources, preparePacks } from '../src/render/pack/pack-resources.ts';
import type { HudState } from '../src/render/types.ts';
import { textsShown, update } from './element-history.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

fakeTextMeasuring();
useRecordingCanvases();

const sourceOf = (id: string) => ({
  manifest: BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!.manifest,
  sha256: null,
});
const VERSUS = sourceOf('builtin:comparison.arc');
const PP = sourceOf('builtin:pp.arc');

const PROGRESS = { fraction: 0.5, elapsedMs: 1000, totalMs: 60_000, intro: false };

/** A play whose pp goes from `from` to `to` at `at`. */
function play(at: number, from: number, to: number) {
  const track = { initial: 0, times: [0, at], values: [from, to] };
  const data = new PackPlayData(1, new Map(), new Map([['pp', track]]), null);
  return (time: number, glideTime = time) => ({
    glideTime,
    state: {
      client: 'lazer',
      widgets: { pp: { current: time < at ? from : to }, progress: PROGRESS },
      packPlay: { get: () => data },
    } as unknown as HudState,
  });
}

function elementOf(source: typeof VERSUS) {
  const element = new PackElement({
    pack: source,
    options: {},
    theme: BUILTIN_THEMES.arc,
    hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
    media: new AssetMedia(),
    background: () => null,
  });
  element.setVisible(true);
  element.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
  return element;
}

/** The numbers an element writes, the lowest first; a text drawn with its shadow counts once. */
function numbers(element: PackElement): number[] {
  const found = textsShown(element).flatMap((text) => {
    const number = /[\d,]*\d/u.exec(text);
    return number === null ? [] : [Number(number[0].replaceAll(',', ''))];
  });
  return [...new Set(found)].sort((a, b) => a - b);
}

describe('a comparison', () => {
  beforeAll(() => preparePacks([VERSUS, PP]));
  afterAll(() => {
    for (const source of [VERSUS, PP]) packResources(source).retire(true);
  });

  it('writes what the pp of each play alone writes at that moment, and their difference', () => {
    const [one, two] = [play(1000, 1200, 1300), play(1100, 90, 1250)];
    const versus = elementOf(VERSUS);
    const alone = [elementOf(PP), elementOf(PP)];
    let gliding = 0;
    // The last time is a jump back.
    for (const time of [900, 1050, 1150, 1250, 1400, 3000, 1150]) {
      // The second play ends at 1,200 ms: its state stays, and its pp comes to the last value.
      const sides = { left: one(time), right: two(Math.min(time, 1200), time) };
      update(versus, { time, hud: { ...sides.left.state, sides } });
      const pps = [sides.left, sides.right].map((side, index) => {
        update(alone[index]!, { time: side.glideTime, hud: side.state });
        return numbers(alone[index]!)[0]!;
      });
      const [first, second] = pps as [number, number];
      const expected = [Math.abs(first - second), first, second].sort((a, b) => a - b);
      expect(numbers(versus), `at ${time}`).toEqual(expected);
      if (time === 3000) expect(second).toBe(1250);
      if (first > 1200 && first < 1300) gliding += 1;
    }
    expect(gliding).toBeGreaterThan(1);
    for (const element of [versus, ...alone]) element.destroy();
  });
});

/** A style that writes `texts`, one line each. */
function writing(type: StylePackManifest['type'], texts: readonly string[]) {
  const manifest: StylePackManifest = {
    format: 'osu-replay-director/style',
    formatVersion: 6,
    id: `example:${type}.written`,
    type,
    name: 'Written',
    version: '1.0.0',
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 400, height: 200, resize: 'scale' },
    place: { x: 0, y: 0 },
    root: texts.map((text, index) => ({ type: 'text', text, y: index * 40, size: 30 })),
  };
  return { manifest, sha256: null };
}

/**
 * A play whose score out of a million goes from `from` to `to` at 1,000 ms; the client's own
 * score, which `score` alone is, is another number.
 */
function scored(from: number, to: number) {
  const data = new PackPlayData(
    1,
    new Map(),
    new Map([
      ['score', { initial: 0, times: [1000], values: [7] }],
      ['score.standardised', { initial: from, times: [1000], values: [to] }],
    ]),
    null,
  );
  const standardisedScores = () => [
    { time: 0, value: from },
    { time: 1000, value: to },
  ];
  return (glideTime: number) => ({
    glideTime,
    state: {
      client: 'stable',
      packPlay: { get: () => data },
      standardisedScores,
    } as unknown as HudState,
  });
}

describe('the score of each side of a comparison', () => {
  const SIDES = writing('comparison', [
    '{left.score}',
    '{round(transition(right.score, 400ms, linear))}',
  ]);
  beforeAll(() => preparePacks([SIDES]));
  afterAll(() => packResources(SIDES).retire(true));

  it('is its play’s score out of a million, gliding by the history of that score', () => {
    const sides = elementOf(SIDES);
    const [one, two] = [scored(100_000, 300_000), scored(200_000, 600_000)];
    for (const [time, left, right] of [
      [500, 100_000, 200_000],
      [1200, 300_000, 400_000],
      [5000, 300_000, 600_000],
    ] as const) {
      const hud = { left: one(time), right: two(time) };
      update(sides, { time, hud: { ...hud.left.state, sides: hud } });
      expect(numbers(sides), `at ${time}`).toEqual([left, right]);
    }
    sides.destroy();
  });
});

/** A play that stops on a fail at `stoppedAt`, or goes on failed from there when null. */
function failedPlay(failedAt: number, stoppedAt: number | null) {
  const data = new PackPlayData(
    1,
    new Map(),
    new Map(),
    failedAt,
    new Map(),
    new Map(),
    null,
    null,
    undefined,
    undefined,
    stoppedAt,
  );
  return (glideTime: number) => ({
    glideTime,
    state: { client: 'lazer', packPlay: { get: () => data } } as unknown as HudState,
  });
}

describe('the time a play failed at', () => {
  const OWN = writing('accuracy', ['{failed.time ?? -1}', '{failed ? 1 : 0}']);
  const SIDES = writing('comparison', ['{left.failed.time ?? -1}', '{right.failed.time ?? -2}']);
  beforeAll(() => preparePacks([OWN, SIDES]));
  afterAll(() => {
    for (const source of [OWN, SIDES]) packResources(source).retire(true);
  });

  it('is written from the moment the play stops, and not for one that goes on', () => {
    const element = elementOf(OWN);
    const stopped = failedPlay(1000, 1000);
    const goesOn = failedPlay(1000, null);
    const at = (play: typeof stopped, time: number) => {
      update(element, { time, hud: play(time).state });
      return textsShown(element);
    };
    expect(at(stopped, 999)).toEqual(['-1', '0']);
    expect(at(stopped, 1000)).toEqual(['1000', '1']);
    expect(at(goesOn, 1000)).toEqual(['-1', '1']);
    element.destroy();
  });

  it('is told of each side by its own play, past its end too', () => {
    const element = elementOf(SIDES);
    const passed = failedPlay(9000, null);
    const stopped = failedPlay(1000, 1000);
    const at = (time: number) => {
      // The play that stopped holds its last state: its glide time goes on.
      const sides = { left: passed(time), right: stopped(time) };
      update(element, { time, hud: { ...sides.left.state, sides } });
      return textsShown(element);
    };
    expect(at(999)).toEqual(['-1', '-2']);
    expect(at(5000)).toEqual(['-1', '1000']);
    element.destroy();
  });
});

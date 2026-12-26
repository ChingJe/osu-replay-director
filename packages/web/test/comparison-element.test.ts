/** The comparison on the screen: the pp of either play, gliding by the history of that play. */
import { BUILTIN_PACKS, BUILTIN_THEMES, PackPlayData } from '@ord/core';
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

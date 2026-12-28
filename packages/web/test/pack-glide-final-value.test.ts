/** The pp of one play comes to its last value although the play's time stays where it failed. */
import { BUILTIN_PACKS, BUILTIN_THEMES, PackPlayData } from '@ord/core';
import { afterAll, beforeAll, expect, it } from 'vitest';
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

const PP = {
  manifest: BUILTIN_PACKS.find((pack) => pack.manifest.id === 'builtin:pp.arc')!.manifest,
  sha256: null,
};

/** The last miss, which is what the play fails by: nothing is judged after it. */
const FAILED_AT = 1000;
const BEFORE = 412;
const AFTER = 371;

const track = { initial: 0, times: [0, FAILED_AT], values: [BEFORE, AFTER] };
const data = new PackPlayData(1, new Map(), new Map([['pp', track]]), FAILED_AT);
const failed = {
  client: 'lazer',
  widgets: {
    pp: { current: AFTER },
    progress: { fraction: 0.5, elapsedMs: 1000, totalMs: 60_000, intro: false },
  },
  packPlay: { get: () => data },
} as unknown as HudState;

beforeAll(() => preparePacks([PP]));
afterAll(() => {
  packResources(PP).retire(true);
});

it('writes the pp of the last miss once the glide past the end is over', () => {
  const element = new PackElement({
    pack: PP,
    options: {},
    theme: BUILTIN_THEMES.arc,
    hitWindows: { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 },
    media: new AssetMedia(),
    background: () => null,
  });
  element.setVisible(true);
  element.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
  const shown = (glideTime?: number): number[] => {
    update(element, {
      time: FAILED_AT,
      hud: glideTime === undefined ? failed : { ...failed, glideTime },
    });
    return textsShown(element).flatMap((text) => (/^\d+$/.test(text) ? [Number(text)] : []));
  };
  // At the moment of the failure the glide has just begun.
  expect(shown()).toContain(BEFORE);
  expect(shown(FAILED_AT + 1000)).toContain(AFTER);
  expect(shown(Number.POSITIVE_INFINITY)).toContain(AFTER);
  // Moved back to before the end, it goes by the state's own time again.
  expect(shown()).toContain(BEFORE);
  element.destroy();
});

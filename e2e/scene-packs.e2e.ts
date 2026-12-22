// A scene drawn from a style pack, on a page of its own (`packages/web/test/scene-pack-harness/`)
// with made-up data, and read back pixel by pixel. The pack is a probe: a bar as wide as the
// play's accuracy, a block that slides in over the first second of the pack's time, a bar that
// grows from the scene's exit, swatches in the colours of the grade and the star rating, the
// plays per month as bars, and texts. The checks are that
//
// - the values of the scene reach the pixels (the accuracy, the colours, the chart's bars, the
//   texts that need data a failed play does not have, what only an online scene shows);
// - a clip shorter than the pack's natural length runs the pack's time faster (the block is further
//   along at the same moment than in a clip of the natural length), and a longer one does not;
// - the scene's exit starts a bar at the pack's time the clock gives;
// - the card's own entrance and exit follow the clip's real time, whatever the speed-up;
// - the card keeps the frame's height and its middle in frames of another shape;
// - a frame is the same picture every time it is drawn, whatever was drawn before.
//
// The pictures are kept in test-results/e2e/scene-packs/ to be looked at.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { validateStylePack } from '@ord/core';
import type { StylePackManifest } from '@ord/core';
import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PixelExtent, ScenePackShot } from '../packages/web/test/scene-pack-harness/main.ts';
import { SAMPLE_USER } from '../test-support/scene-data.ts';
import { openHarness } from './harness-page.ts';
import type { HarnessPage } from './harness-page.ts';
import { screenshotDir } from './launch.ts';

const outDir = path.join(screenshotDir, 'scene-packs');

/** The colours the probe draws with. */
const RED: [number, number, number] = [0xff, 0x50, 0x50];
const BLUE: [number, number, number] = [0x30, 0x70, 0xff];
const GREEN: [number, number, number] = [0x30, 0xd0, 0x60];
const GOLD: [number, number, number] = [0xff, 0xd3, 0x6e];
const YELLOW: [number, number, number] = [0xf0, 0xe0, 0x30];
/** The silver of an SH, and the failure colour of an F. */
const SILVER: [number, number, number] = [0xd5, 0xdb, 0xe6];
const FAILURE: [number, number, number] = [0xff, 0x6b, 0x78];

/** The probe: every number in it is a place, a length or a share the test can work out. */
const PROBE: StylePackManifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'test:playerCard.probe',
  type: 'playerCard',
  name: 'Probe',
  version: '1.0.0',
  author: 'tester',
  license: 'CC0-1.0',
  box: { width: 1920, height: 1080, resize: 'scale' },
  place: { x: 0, y: 0 },
  scene: { natural: 4000, settle: 1000, in: 500, out: 400 },
  keyframes: {
    slide: { '0%': { translate: [-600, 0] }, '100%': { translate: [0, 0] } },
  },
  root: [
    // As wide as the play's accuracy is of 1000 px: 987 px, from x 100.
    {
      type: 'rect',
      id: 'accuracy',
      x: 100,
      y: 100,
      width: '1000 * play.accuracy',
      height: 60,
      fill: '#ff5050',
    },
    // Slides in from 600 px left over the first 1000 ms of the pack's time; rests at x 800.
    {
      type: 'rect',
      id: 'slide',
      x: 800,
      y: 200,
      width: 200,
      height: 60,
      fill: '#3070ff',
      animations: [{ keyframes: 'slide', on: 'scene.enter', duration: 1000, easing: 'linear' }],
    },
    // Grows from the scene's exit by 1 px per ms of the pack's time, up to 300 px.
    {
      type: 'rect',
      id: 'exit',
      x: 100,
      y: 300,
      width: 'min(since(scene.exit) ?? 0, 300)',
      height: 40,
      fill: '#30d060',
    },
    {
      type: 'rect',
      id: 'grade',
      x: 1500,
      y: 100,
      width: 60,
      height: 60,
      fill: 'play.grade.colour',
    },
    {
      type: 'rect',
      id: 'stars',
      x: 1500,
      y: 200,
      width: 60,
      height: 60,
      fill: 'beatmap.stars.colour',
    },
    // Only there with the website's data.
    {
      type: 'rect',
      id: 'online',
      x: 1700,
      y: 500,
      width: 60,
      height: 60,
      fill: '#f0e030',
      visible: 'scene.online',
    },
    // The plays per month: a bar each, 6 px wide, at its place along 1000 px, 150 px for the top.
    {
      type: 'repeat',
      id: 'months',
      each: 'player.monthlyPlays',
      max: 200,
      item: {
        type: 'rect',
        x: '100 + item.x * 1000',
        y: '600 - item.y * 150',
        width: 6,
        height: 'item.y * 150',
        fill: '#ffd36e',
      },
    },
    {
      type: 'text',
      id: 'name',
      text: '{player.name}',
      x: 100,
      y: 700,
      size: 48,
      colour: '#ffffff',
    },
    // A failed play has no pp: no text, not an empty one.
    { type: 'text', id: 'pp', text: '{play.pp.text}', x: 100, y: 800, size: 48, colour: '#ffffff' },
  ],
} as unknown as StylePackManifest;

let harness: HarnessPage;
let page: Page;

beforeAll(async () => {
  const checked = validateStylePack(JSON.parse(JSON.stringify(PROBE)), []);
  if (!checked.ok) throw new Error(checked.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  harness = await openHarness('scene-pack-harness', 'window.__scenePackHarness !== undefined');
  page = harness.page;
  await mkdir(outDir, { recursive: true });
}, 300_000);

afterAll(async () => {
  await harness?.close();
});

type Shot = Pick<ScenePackShot, 'sceneTime' | 'duration'> & Partial<ScenePackShot>;

/** A frame of the probe: the made-up play, with the website's data and passed unless said. */
function shot(change: Shot): ScenePackShot {
  return {
    manifest: PROBE,
    online: true,
    failed: false,
    width: 1920,
    height: 1080,
    ...change,
  };
}

function draw(change: Shot): Promise<string> {
  return page.evaluate((s) => window.__scenePackHarness!.scene(s), shot(change));
}

function sample(picture: string, points: [number, number][]): Promise<[number, number, number][]> {
  return page.evaluate(([p, at]) => window.__scenePackHarness!.sample(p, at), [picture, points] as [
    string,
    [number, number][],
  ]);
}

function extent(
  picture: string,
  colour: [number, number, number],
  box?: { x: number; y: number; width: number; height: number },
  tolerance = 10,
): Promise<PixelExtent | null> {
  return page.evaluate(([p, match, area]) => window.__scenePackHarness!.extent(p, match, area), [
    picture,
    { colour, tolerance },
    box,
  ] as [string, { colour: [number, number, number]; tolerance: number }, typeof box]);
}

async function save(name: string, dataUrl: string): Promise<void> {
  const data = dataUrl.slice(dataUrl.indexOf(',') + 1);
  await writeFile(path.join(outDir, `${name}.png`), Buffer.from(data, 'base64'));
}

/** The card's own look at `t` of a clip `length` long (entrance 500 ms, exit 400 ms). */
function card(t: number, length: number): { alpha: number; scale: number } {
  const entrance = 1 - (1 - Math.min(1, Math.max(0, t / 500))) ** 3;
  const exit = Math.min(1, Math.max(0, (length - t) / 400));
  return {
    alpha: Math.min(entrance, exit),
    scale: (0.96 + 0.04 * entrance) * (1 + 0.015 * (1 - exit)),
  };
}

/** Where a point of the card lands in `frame`, which the card fits, when it is `scale` as large. */
function placed(x: number, y: number, frame: { width: number; height: number }, scale = 1) {
  const s = Math.min(frame.width / 1920, frame.height / 1080) * scale;
  return { x: frame.width / 2 + (x - 960) * s, y: frame.height / 2 + (y - 540) * s };
}

const near = (found: number, wanted: number, by = 3): void => {
  expect(Math.abs(found - wanted), `${found} is ${wanted} within ${by}`).toBeLessThanOrEqual(by);
};

/** The rectangle `box` of the probe where the block that slides in is. */
const SLIDE_AREA = { x: 0, y: 190, width: 1920, height: 80 };

describe('the values of the scene reach the pixels', () => {
  it('draws the bar as wide as the accuracy, and the colours of the grade and the star rating', async () => {
    const picture = await draw({ sceneTime: 1000, duration: 4000 });
    await save('values', picture);
    const bar = (await extent(picture, RED, { x: 0, y: 90, width: 1920, height: 80 }))!;
    // 987.14 px from x 100.
    expect(bar.left).toBe(100);
    near(bar.right, 100 + 987.14 - 1, 1);
    expect([bar.top, bar.bottom]).toEqual([100, 159]);
    const [grade, stars] = await sample(picture, [
      [1530, 130],
      [1530, 230],
    ]);
    // SH is silver.
    expect(grade!.every((channel, i) => Math.abs(channel - SILVER[i]!) <= 2)).toBe(true);
    // 7.214 stars is 51.4 % of the way from the stop at 6.7 (#6563de) to the one at 7.7 (#18158e).
    const spectrum = [0x65, 0x63, 0xde].map(
      (from, i) => from + ([0x18, 0x15, 0x8e][i]! - from) * 0.514,
    );
    for (const [i, channel] of stars!.entries()) near(channel, spectrum[i]!, 2);
  });

  it('draws a failed play with the colour of an F, and without the text it has no data for', async () => {
    const passed = await draw({ sceneTime: 1000, duration: 4000 });
    const failed = await draw({ sceneTime: 1000, duration: 4000, failed: true });
    await save('failed', failed);
    const [grade] = await sample(failed, [[1530, 130]]);
    expect(grade!.every((channel, i) => Math.abs(channel - FAILURE[i]!) <= 2)).toBe(true);
    // The pp is a text of the passed play at y 800, and nowhere in the failed one's frame.
    const text = { x: 90, y: 790, width: 600, height: 80 };
    const white: [number, number, number] = [255, 255, 255];
    expect(await extent(passed, white, text, 30)).not.toBeNull();
    expect(await extent(failed, white, text, 30)).toBeNull();
    // The player's name is there in both.
    const name = { x: 90, y: 690, width: 800, height: 80 };
    expect(await extent(passed, white, name, 30)).not.toBeNull();
    expect(await extent(failed, white, name, 30)).not.toBeNull();
  });

  it('draws what only an online scene has, and leaves the rest of the offline scene as it was', async () => {
    const online = await draw({ sceneTime: 1000, duration: 4000 });
    const offline = await draw({ sceneTime: 1000, duration: 4000, online: false });
    await save('offline', offline);
    const area = { x: 1690, y: 490, width: 80, height: 80 };
    const found = await extent(online, YELLOW, area);
    expect(found).not.toBeNull();
    expect([found!.left, found!.right, found!.top, found!.bottom]).toEqual([1700, 1759, 500, 559]);
    expect(await extent(offline, YELLOW, area)).toBeNull();
    // No plays per month without the website either.
    expect(await extent(offline, GOLD, { x: 0, y: 400, width: 1920, height: 300 })).toBeNull();
    // The accuracy is of the replay, and is drawn in both.
    expect(await extent(offline, RED)).not.toBeNull();
  });

  it('draws a bar for each month of the chart, as high as the month’s share of the axis top', async () => {
    const picture = await draw({ sceneTime: 1000, duration: 4000 });
    const counts = SAMPLE_USER.monthlyPlayCounts.map((month) => month.count);
    const peak = Math.max(...counts);
    // The axis top: the step rounded to 1, 2 or 5 powers of ten, and the top above the peak by 8 %.
    const raw = peak / 2.5;
    const power = 10 ** Math.floor(Math.log10(raw));
    const unit = raw / power;
    const step = (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
    const top = Math.ceil((peak * 1.08) / step) * step;
    const bars = (await extent(picture, GOLD, { x: 0, y: 400, width: 1920, height: 300 }))!;
    expect(bars.left).toBe(100);
    expect(bars.bottom).toBe(599);
    near(bars.top, 600 - (peak / top) * 150, 1);
    // The last bar is 6 px wide at 1000 px along.
    near(bars.right, 100 + 1000 + 5, 1);
    // Every month's bar is as high as its count: gold just inside its top, and none just above.
    const inside: [number, number][] = [];
    const above: [number, number][] = [];
    counts.forEach((count, i) => {
      const x = Math.floor(100 + (i / (counts.length - 1)) * 1000 + 3);
      const height = (count / top) * 150;
      inside.push([x, Math.ceil(600 - height) + 2]);
      above.push([x, Math.floor(600 - height) - 2]);
    });
    const isGold = (colour: number[]): boolean =>
      colour.every((channel, i) => Math.abs(channel - GOLD[i]!) <= 6);
    expect((await sample(picture, inside)).filter((colour) => !isGold(colour))).toEqual([]);
    expect((await sample(picture, above)).filter(isGold)).toEqual([]);
  });
});

describe('the clock of the scene', () => {
  /** Where the block that slides in has its left edge: 800 − 600 × (the pack's time ÷ 1000). */
  async function slideLeft(change: Shot): Promise<number> {
    const picture = await draw(change);
    const block = await extent(picture, BLUE, SLIDE_AREA);
    expect(block, JSON.stringify(change)).not.toBeNull();
    return block!.left;
  }

  it('runs the pack’s time faster in a clip shorter than the natural length', async () => {
    // At 500 ms the pack of a clip of the natural length (4000) is at 500 and has the block at 500;
    // the card is whole (its entrance, 500 ms, is over).
    near(await slideLeft({ sceneTime: 500, duration: 4000 }), 500, 1);
    // A clip of 2000 ms runs at 2: 1000, the block is at rest.
    near(await slideLeft({ sceneTime: 500, duration: 2000 }), 800, 1);
    // A clip of 8000 ms is longer than the natural length: no speed-up.
    near(await slideLeft({ sceneTime: 500, duration: 8000 }), 500, 1);
    // At 750 ms: 650 for the natural length, and at rest for a clip of 2000.
    near(await slideLeft({ sceneTime: 750, duration: 4000 }), 650, 1);
    near(await slideLeft({ sceneTime: 750, duration: 2000 }), 800, 1);
    // A clip of 3000 runs at 4/3: 750 × 4/3 = 1000 at 750 ms.
    near(await slideLeft({ sceneTime: 750, duration: 3000 }), 800, 1);
    near(await slideLeft({ sceneTime: 600, duration: 3000 }), 800 - 600 * (1 - 0.8), 1);
  });

  it('starts the bar of the exit `out` before the end of the clip, in the pack’s time', async () => {
    const width = async (change: Shot): Promise<number> => {
      const picture = await draw(change);
      // The green as the card's fade leaves it over the black frame.
      const alpha = card(change.sceneTime, change.duration).alpha;
      const faded = GREEN.map((channel) => channel * alpha) as [number, number, number];
      const bar = await extent(picture, faded, { x: 0, y: 290, width: 1920, height: 60 }, 12);
      return bar === null ? 0 : bar.right - bar.left + 1;
    };
    const scale = (t: number, length: number): number => card(t, length).scale;
    // A clip of 2000: the pack runs at 2, the exit is at (2000 − 400) × 2 = 3200 of the pack's time.
    expect(await width({ sceneTime: 1580, duration: 2000 })).toBe(0);
    const at1700 = await width({ sceneTime: 1700, duration: 2000 });
    // 3400 − 3200 = 200 px, a card at that moment that scale as large.
    near(at1700, 200 * scale(1700, 2000), 4);
    // Held to 300 px, which is as long as the bar grows.
    const at1800 = await width({ sceneTime: 1800, duration: 2000 });
    near(at1800, 300 * scale(1800, 2000), 4);
    // A clip of the natural length: the exit is at 3600, so 3700 ms is 100 px.
    near(await width({ sceneTime: 3700, duration: 4000 }), 100 * scale(3700, 4000), 4);
    expect(await width({ sceneTime: 3500, duration: 4000 })).toBe(0);
  });
});

describe('the card’s own entrance and exit', () => {
  it('follow the real time of the clip, whatever its speed-up is', async () => {
    const barRed = async (t: number, length: number): Promise<number> => {
      const picture = await draw({ sceneTime: t, duration: length });
      const at = placed(300, 130, { width: 1920, height: 1080 }, card(t, length).scale);
      const [colour] = await sample(picture, [[Math.round(at.x), Math.round(at.y)]]);
      return colour![0]!;
    };
    for (const length of [2000, 4000, 9000]) {
      // The entrance is the same 500 ms at 250 ms: an eased 0.875 of the card's red.
      near(await barRed(250, length), 255 * card(250, length).alpha, 4);
      // Whole from 500 ms to 400 ms before the end.
      near(await barRed(600, length), 255, 2);
      // Half way through the exit.
      near(await barRed(length - 200, length), 255 * 0.5, 4);
    }
    // Nothing at the very start: the card has not come in yet.
    const first = await draw({ sceneTime: 0, duration: 4000 });
    expect(await extent(first, [0, 0, 0], undefined, 1)).not.toBeNull();
    expect(await extent(first, RED, undefined, 40)).toBeNull();
  });
});

describe('the card in a frame of another shape', () => {
  /** Where the block that rests at x 800–1000, y 200–260 lands in a frame, once everything is in. */
  const rest = { sceneTime: 1000, duration: 4000 };

  it('fits the frame and keeps its middle', async () => {
    for (const frame of [
      { width: 1920, height: 1080 },
      { width: 1280, height: 720 },
      { width: 1000, height: 1000 },
      { width: 2560, height: 1080 },
      { width: 800, height: 1400 },
    ]) {
      const picture = await draw({ ...rest, ...frame });
      await save(`frame-${frame.width}x${frame.height}`, picture);
      const block = (await extent(picture, BLUE, undefined, 12))!;
      const top = placed(800, 200, frame);
      const bottom = placed(1000, 260, frame);
      near(block.left, top.x, 2);
      near(block.right + 1, bottom.x, 2);
      near(block.top, top.y, 2);
      near(block.bottom + 1, bottom.y, 2);
    }
  });
});

describe('a frame', () => {
  it('is the same picture every time it is drawn, whatever was drawn before', async () => {
    const wanted = await draw({ sceneTime: 1300, duration: 2500 });
    await draw({ sceneTime: 0, duration: 2500 });
    await draw({ sceneTime: 2400, duration: 2500, failed: true });
    expect(await draw({ sceneTime: 1300, duration: 2500 })).toBe(wanted);
    await draw({ sceneTime: 1300, duration: 9000 });
    expect(await draw({ sceneTime: 1300, duration: 2500 })).toBe(wanted);
  });
});

describe('a pack drawn once as a picture (StillPack)', () => {
  const small = { sceneTime: 1300, duration: 4000, width: 320, height: 180 };

  it('is the same picture from the shared renderer, from its cache and from a new one', async () => {
    const { shared, cached, fresh } = await page.evaluate(
      (s) => window.__scenePackHarness!.still(s),
      shot(small),
    );
    await save('still', shared);
    expect(cached).toBe(shared);
    expect(fresh).toBe(shared);
    // The pack's own colours are where it draws them: the accuracy bar (987 px from x 100, y
    // 100–160 of 1920 × 1080) and the swatch of the grade, scaled to 320 px.
    const [bar, grade, empty] = await sample(shared, [
      [60, 22],
      [255, 22],
      [160, 170],
    ]);
    for (const [found, wanted] of [
      [bar, RED],
      [grade, SILVER],
    ] as const) {
      for (const [i, channel] of found!.entries()) near(channel, wanted[i]!, 4);
    }
    // Where the pack draws nothing there is nothing: transparent, which reads as black here.
    expect(empty).toEqual([0, 0, 0]);
  });

  it('is another picture at another size, and a failed play’s is not a passed play’s', async () => {
    const still = (s: ScenePackShot) =>
      page.evaluate((x) => window.__scenePackHarness!.still(x), s);
    const base = (await still(shot(small))).shared;
    expect((await still(shot({ ...small, width: 640, height: 360 }))).shared).not.toBe(base);
    expect((await still(shot({ ...small, failed: true }))).shared).not.toBe(base);
  });
});

describe('the harness', () => {
  it('logs no error', () => {
    expect(harness.errors).toEqual([]);
  });
});

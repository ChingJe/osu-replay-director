/**
 * The HUD drawn from a layout: rectangles scaled to every output size, rotation and opacity,
 * the layout's order (and what goes behind the playfield), and
 * styles the renderer does not draw falling back to their type's default.
 */
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CLASSIC_THEME,
  NO_KEYS,
  OUTPUT_RESOLUTIONS,
  defaultLayout,
  defaultSkinIni,
} from '@ord/core';
import type { PlacedElement, VideoLayout } from '@ord/core';
import { Hud } from '../src/render/hud/hud.ts';
import { placeAnchored, placeInBox } from '../src/render/hud/placement.ts';
import { computeLayout } from '../src/render/layout.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { ElementShown, HudState } from '../src/render/types.ts';
import type { Placement } from '@ord/core/edit';

const TEXTURES = {
  image: () => null,
  animation: () => [],
  frameDuration: () => 1000,
  font: () => new Map(),
} as unknown as SkinTextures;
const WINDOWS = { hit300: 31.5, hit100: 75.5, hit50: 119.5, missAfter: 121 };
const STATE: HudState = {
  score: 0,
  combo: 0,
  accuracy: 1,
  client: 'lazer',
  health: 1,
  showSkip: false,
  countdown: null,
  songProgress: null,
  keys: { ...NO_KEYS, labels: ['K1', 'K2'], down: [false, false], counts: [0, 0] },
  hitError: { unstableRate: null, marks: [], average: 0 },
  judgements: { count300: 0, count100: 0, count50: 0, countMiss: 0 },
};

/** The default layout with `change` made to the element `id`. */
function layoutWith(changes: Record<string, Partial<PlacedElement>>): VideoLayout {
  const layout = defaultLayout();
  for (const [id, change] of Object.entries(changes)) {
    Object.assign(
      layout.elements.find((element) => element.id === id)!,
      change,
    );
  }
  return layout;
}

function hudOf(layout: VideoLayout): Hud {
  const hud = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, {
    layout,
    theme: CLASSIC_THEME,
  });
  hud.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
  return hud;
}

/** The holder of the element `id`'s display (found by hiding it). */
function holderOf(hud: Hud, id: string): Container {
  const holders = [...hud.below.children, ...hud.container.children];
  hud.setVisible(id, true);
  const before = holders.map((holder) => holder.children[0]!.visible);
  hud.setVisible(id, false);
  const index = holders.findIndex((holder, i) => before[i] && !holder.children[0]!.visible);
  hud.setVisible(id, true);
  if (index < 0) throw new Error(`${id} is not drawn`);
  return holders[index]!;
}

function texts(node: Container): Text[] {
  if (node instanceof Text) return [node];
  return node.children.flatMap((child) => texts(child as Container));
}

fakeTextMeasuring();

afterEach(() => {
  vi.restoreAllMocks();
});

describe('placing an element in its box', () => {
  const natural = { width: 200, height: 100 };

  it('scales the rectangle with the frame at every output size', () => {
    const rect = { x: 100, y: 50, width: 400, height: 150 };
    for (const { width, height } of OUTPUT_RESOLUTIONS) {
      const s = height / 1080;
      const free = placeInBox(
        { frameWidth: width, frameHeight: height, rect, anchor: 'auto', rotation: 0 },
        natural,
        false,
      );
      expect(free.x).toBeCloseTo(100 * s, 9);
      expect(free.y).toBeCloseTo(50 * s, 9);
      expect(free.scaleX).toBeCloseTo(2 * s, 9);
      expect(free.scaleY).toBeCloseTo(1.5 * s, 9);
      expect(free.contentScale).toBe(2);
      // Kept in proportion: the smaller ratio, centred across the rectangle.
      const uniform = placeInBox(
        { frameWidth: width, frameHeight: height, rect, anchor: 'auto', rotation: 0 },
        natural,
        true,
      );
      expect(uniform.scaleX).toBeCloseTo(1.5 * s, 9);
      expect(uniform.scaleY).toBeCloseTo(1.5 * s, 9);
      expect(uniform.x).toBeCloseTo((100 + (400 - 300) / 2) * s, 9);
      expect(uniform.y).toBeCloseTo(50 * s, 9);
    }
  });

  it('gives a widget at its natural size exactly the frame scale', () => {
    const rect = { x: 1832, y: 380, width: 72, height: 160 };
    for (const { width, height } of OUTPUT_RESOLUTIONS) {
      const placed = placeInBox(
        { frameWidth: width, frameHeight: height, rect, anchor: 'auto', rotation: 0 },
        rect,
        true,
      );
      const s = height / 1080;
      expect(placed).toEqual({
        x: width - (1920 - 1832) * s,
        y: 380 * s,
        pivotX: 0,
        pivotY: 0,
        scaleX: s,
        scaleY: s,
        rotation: 0,
        contentScale: 1,
      });
    }
  });

  it('turns the element clockwise about the centre of its rectangle', () => {
    const rect = { x: 100, y: 100, width: 200, height: 100 };
    const placed = placeInBox(
      { frameWidth: 1920, frameHeight: 1080, rect, anchor: 'auto', rotation: 90 },
      natural,
      false,
    );
    expect(placed.rotation).toBeCloseTo(Math.PI / 2, 12);
    // The top left corner of the box goes to the top right of the turned box: about the
    // centre (200, 150), (100, 100) turns to (250, 50).
    expect(placed.x).toBeCloseTo(250, 9);
    expect(placed.y).toBeCloseTo(50, 9);
    const half = placeInBox(
      { frameWidth: 1280, frameHeight: 720, rect, anchor: 'auto', rotation: 180 },
      natural,
      false,
    );
    expect(half.x).toBeCloseTo(300 * (720 / 1080), 9);
    expect(half.y).toBeCloseTo(200 * (720 / 1080), 9);
  });
});

describe('placing an element that places itself', () => {
  it('keeps the point that stays put and scales by the height', () => {
    // A score-like box in the top right corner, 100 x 40 skin pixels.
    const box = { x: 1265, y: 0, width: 100, height: 40, alignX: 1, alignY: 0 };
    const rect = { x: 100, y: 200, width: 300, height: 120 };
    for (const { width, height } of OUTPUT_RESOLUTIONS) {
      const s = height / 1080;
      // Frame pixels per skin pixel of a 16:9 frame.
      const scale = height / 768;
      const placed = placeAnchored(
        { frameWidth: width, frameHeight: height, rect, anchor: 'auto', rotation: 0 },
        box,
        scale,
      );
      expect(placed.x).toBeCloseTo(400 * s, 9);
      expect(placed.y).toBeCloseTo(200 * s, 9);
      expect(placed.pivotX).toBeCloseTo(1365 * scale, 9);
      expect(placed.pivotY).toBe(0);
      expect(placed.scaleX).toBeCloseTo((120 * s) / (40 * scale), 9);
      expect(placed.scaleY).toBe(placed.scaleX);
    }
  });
});

describe('the HUD from a layout', () => {
  it('moves, scales, turns and fades a widget as its element says', async () => {
    const hud = hudOf(
      layoutWith({
        judgements: {
          rect: { x: 40, y: 600, width: 300, height: 198 },
          rotation: 90,
          opacity: 0.5,
        },
      }),
    );
    const holder = holderOf(hud, 'judgements');
    expect(holder.scale.x).toBeCloseTo(1.5, 9);
    expect(holder.scale.y).toBeCloseTo(1.5, 9);
    expect(holder.rotation).toBeCloseTo(Math.PI / 2, 9);
    expect(holder.alpha).toBe(0.5);
    // Its texts are drawn for the size they are shown at.
    // A pack draws once its resources (none, for this one) have settled.
    await new Promise((resolve) => setTimeout(resolve, 0));
    hud.update(STATE, 0);
    expect(texts(holder)[0]!.resolution).toBeCloseTo(1.5, 9);
    // The other elements are as they were.
    const keys = holderOf(hud, 'keys');
    expect([keys.x, keys.y, keys.scale.x, keys.rotation, keys.alpha]).toEqual([1832, 380, 1, 0, 1]);
  });

  it("moves and scales the skin's elements from where the skin puts them", () => {
    const plain = hudOf(defaultLayout());
    const skip = holderOf(plain, 'skip');
    expect([skip.x, skip.y, skip.scale.x, skip.pivot.x]).toEqual([0, 0, 1, 0]);
    const moved = hudOf(
      layoutWith({ countdown: { rect: { x: 100, y: 100, width: 520, height: 300 } } }),
    );
    const countdown = holderOf(moved, 'countdown');
    // Its natural box (the number and the bar) is 260 x 94 skin pixels about the middle, from
    // 42 above it; its centre goes to the rectangle's.
    const skinScale = 1080 / 768;
    expect(countdown.scale.x).toBeCloseTo(300 / (94 * skinScale), 9);
    expect(countdown.x).toBeCloseTo(360, 9);
    expect(countdown.y).toBeCloseTo(250, 9);
    expect(countdown.pivot.x).toBeCloseTo(960, 9);
    expect(countdown.pivot.y).toBeCloseTo((384 - 42 + 47) * skinScale, 9);
  });

  it("turns a skin element without a rectangle about its own place, in any frame's shape", () => {
    for (const [width, height] of [
      [1920, 1080],
      [1440, 1080],
    ] as const) {
      const hud = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, {
        layout: layoutWith({ countdown: { rotation: 180 } }),
        theme: CLASSIC_THEME,
      });
      const frame = computeLayout(width, height);
      hud.layout({ frame, resolution: 1 });
      const holder = holderOf(hud, 'countdown');
      // The centre of its box (the number and the bar, 260 x 94 skin pixels from 42 above the
      // frame's middle) stays where it is.
      const centre = {
        x: width / 2,
        y: (height / frame.skinScale / 2 - 42 + 47) * frame.skinScale,
      };
      const cos = Math.cos(holder.rotation);
      const sin = Math.sin(holder.rotation);
      const dx = (centre.x - holder.pivot.x) * holder.scale.x;
      const dy = (centre.y - holder.pivot.y) * holder.scale.y;
      expect(holder.x + cos * dx - sin * dy).toBeCloseTo(centre.x, 6);
      expect(holder.y + sin * dx + cos * dy).toBeCloseTo(centre.y, 6);
      expect(holder.scale.x).toBeCloseTo(1, 9);
    }
  });

  it('stacks the elements in the layout’s order, those before the playfield behind it', () => {
    const layout = defaultLayout();
    const at = (id: string) => layout.elements.findIndex((element) => element.id === id);
    // The pp to the front, the key overlay behind the playfield.
    const [pp] = layout.elements.splice(at('pp'), 1);
    layout.elements.push(pp!);
    const [keys] = layout.elements.splice(at('keys'), 1);
    layout.elements.unshift(keys!);
    const hud = hudOf(layout);
    expect(hud.below.children).toEqual([holderOf(hud, 'keys')]);
    expect(hud.container.children.at(-1)).toBe(holderOf(hud, 'pp'));
    expect(hud.container.children).toHaveLength(22);
  });

  it('leaves out elements that do not show in the gameplay', () => {
    const hud = hudOf(layoutWith({ pp: { scenes: ['results'] } }));
    expect(() => holderOf(hud, 'pp')).toThrow('pp is not drawn');
    expect(hud.container.children).toHaveLength(22);
  });

  it("draws a style it does not know in its type's default", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const layout = layoutWith({ pp: { styleId: 'builtin:pp.neon', options: { glow: 3 } } });
    const hud = hudOf(layout);
    expect(hud.warnings).toEqual([
      {
        problem: 'unknown',
        styleId: 'builtin:pp.neon',
        type: 'pp',
        fallback: 'builtin:pp.classic',
      },
    ]);
    expect(warn).toHaveBeenCalledTimes(1);
    // The pp in the classic style, which shows nothing until the play's values are known.
    hud.update({ ...STATE, widgets: null }, 0);
    expect(texts(holderOf(hud, 'pp'))).toEqual([]);
  });

  it('takes new places without making the parts again, and only when nothing else changed', () => {
    const layout = defaultLayout();
    const hud = hudOf(layout);
    const holder = holderOf(hud, 'pp');
    const moved = layoutWith({ pp: { rect: { x: 100, y: 100, width: 380, height: 80 } } });
    expect(hud.retarget({ layout: moved, theme: CLASSIC_THEME })).toBe(true);
    hud.layout({ frame: computeLayout(1920, 1080), resolution: 1 });
    expect(holderOf(hud, 'pp')).toBe(holder);
    expect(holder.position.x).toBeCloseTo(100);
    expect(holder.scale.x).toBeCloseTo(2);
    const restyled = layoutWith({ pp: { options: { showFc: false } } });
    expect(hud.retarget({ layout: restyled, theme: CLASSIC_THEME })).toBe(false);
    expect(hud.retarget({ layout: moved, theme: { ...CLASSIC_THEME, accent: '#123456' } })).toBe(
      false,
    );
  });

  it('gives each element’s box in reference pixels, the skin’s by where the skin draws it', () => {
    const frame = computeLayout(1280, 720);
    const hud = hudOf(
      layoutWith({ skinScore: { rect: { x: 1500, y: 0, width: 999, height: 60 } } }),
    );
    const boxes = hud.boxes(frame);
    expect(boxes.get('pp')).toEqual({ x: 1710, y: 134, width: 190, height: 40 });
    const score = boxes.get('skinScore')!;
    // Its height is the rectangle's, its width the skin's (none here: no digits are loaded), and
    // it stays aligned by its right edge.
    expect(score.height).toBe(60);
    expect(score.x + score.width).toBeCloseTo(1500 + 999);
  });
});

describe('an element as the time line shows it', () => {
  const REST: Placement = {
    rect: null,
    position: [0, 0],
    scale: 1,
    rotation: 0,
    opacity: 1,
    crop: [0, 0, 0, 0],
  };
  const frame = computeLayout(1920, 1080);

  /** A HUD of the default layout over a time line that shows `at(time)`. */
  function followed(at: (time: number) => ReadonlyMap<string, ElementShown> | null): Hud {
    const hud = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, {
      layout: defaultLayout(),
      theme: CLASSIC_THEME,
      shown: at,
    });
    hud.layout({ frame, resolution: 1 });
    hud.update({ ...STATE, widgets: null }, 0);
    return hud;
  }
  const drawnOf = (hud: Hud, id: string) => hud.drawn(frame).find((element) => element.id === id)!;

  it('draws an element where its clip puts it, and hides the ones without a clip', () => {
    const shown = new Map<string, ElementShown>([
      [
        'pp',
        {
          placement: {
            ...REST,
            rect: { x: 100, y: 200, width: 300, height: 60 },
            position: [40, -20],
            scale: 2,
          },
          opacity: 0.5,
          clock: null,
        },
      ],
    ]);
    const hud = followed(() => shown);
    const pp = drawnOf(hud, 'pp');
    // The clip's box, scaled by 2 about its centre (250, 230) and moved by (40, -20).
    expect(pp.box.width).toBeCloseTo(600);
    expect(pp.box.height).toBeCloseTo(120);
    expect(pp.box.x + pp.box.width / 2).toBeCloseTo(290);
    expect(pp.box.y + pp.box.height / 2).toBeCloseTo(210);
    expect(pp.opacity).toBe(0.5);
    expect(pp.visible).toBe(true);
    // An element the time line has no clip of there is not drawn, whatever the layout says.
    expect(drawnOf(hud, 'judgements').visible).toBe(false);
  });

  it('follows the clip’s turn, and takes the layout’s box for a clip without one', () => {
    const shown = new Map<string, ElementShown>([
      ['pp', { placement: { ...REST, rotation: 10 }, opacity: 1, clock: null }],
    ]);
    const hud = followed(() => shown);
    const pp = drawnOf(hud, 'pp');
    // The layout's box (1710, 134, 190x40), turned by the clip's 10 degrees about its centre.
    expect(pp.box.x).toBeCloseTo(1710);
    expect(pp.box.y).toBeCloseTo(134);
    expect(pp.box.width).toBeCloseTo(190);
    expect(pp.box.height).toBeCloseTo(40);
    expect(pp.rotation).toBeCloseTo(10);
  });

  it('is the layout’s own where the time line has nothing to say, and when the look has none', () => {
    const layout = defaultLayout();
    for (const hud of [followed(() => null), hudOf(layout)]) {
      const pp = drawnOf(hud, 'pp');
      expect(pp.box).toEqual({ x: 1710, y: 134, width: 190, height: 40 });
      expect(pp.visible).toBe(true);
      expect(pp.opacity).toBe(1);
    }
  });

  it('keeps the box the studio works the clips’ places out of (`boxes`) the layout’s', () => {
    const shown = new Map<string, ElementShown>([
      ['pp', { placement: { ...REST, position: [500, 0] }, opacity: 1, clock: null }],
    ]);
    const hud = followed(() => shown);
    expect(hud.boxes(frame).get('pp')).toEqual({ x: 1710, y: 134, width: 190, height: 40 });
    expect(drawnOf(hud, 'pp').box.x).toBeCloseTo(2210);
  });

  it('moves the part it placed, and back when the clip is gone', () => {
    let shown: ReadonlyMap<string, ElementShown> | null = new Map([
      ['pp', { placement: { ...REST, position: [100, 50] }, opacity: 1, clock: null }],
    ]);
    const hud = followed(() => shown);
    const holder = holderOf(hud, 'pp');
    const at = holder.position.x;
    shown = new Map([
      ['pp', { placement: { ...REST, position: [300, 50] }, opacity: 1, clock: null }],
    ]);
    hud.update({ ...STATE, widgets: null }, 16);
    expect(holder.position.x).toBeCloseTo(at + 200);
    shown = null;
    hud.update({ ...STATE, widgets: null }, 32);
    expect(holder.position.x).toBeCloseTo(at - 100);
  });
});

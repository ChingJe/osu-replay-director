/**
 * The HUD drawn from the element clips of a time line: rectangles scaled to every output size,
 * rotation and opacity, the tracks' order (and what goes behind the playfield), and styles the
 * renderer does not draw falling back to their type's default.
 */
import { Text } from 'pixi.js';
import type { Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLASSIC_THEME, NO_KEYS, OUTPUT_RESOLUTIONS, defaultSkinIni } from '@ord/core';
import { applyEdit, elementClipsOf } from '@ord/core/edit';
import type { ElementClipType } from '@ord/core/edit';
import { Hud } from '../src/render/hud/hud.ts';
import { placeAnchored, placeInBox } from '../src/render/hud/placement.ts';
import { computeLayout } from '../src/render/layout.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import type { ElementShown, HudState, VideoLook } from '../src/render/types.ts';
import type { Placement } from '@ord/core/edit';
import { hudLookOf, keyOf, partOf, soloLookOf, withChanges } from './hud-look.ts';
import type { ClipChange } from './hud-look.ts';
import { editContext, newTimeline } from './project-fixtures.ts';
import { nextTurn } from '../../../test-support/timing.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

// The shapes of the packs are drawn smooth on canvases that only write down what they are asked.
useRecordingCanvases();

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

const FRAME = computeLayout(1920, 1080);

/** A HUD of `look`, laid out in a full HD frame and shown the state at time 0. */
function hudOf(look: VideoLook): Hud {
  const hud = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, look);
  hud.layout({ frame: FRAME, resolution: 1 });
  hud.update({ ...STATE, widgets: null }, 0);
  return hud;
}

/** The holder of the only look a HUD made by {@link soloLookOf} draws. */
function soloHolder(hud: Hud): Container {
  const holders = [...hud.stack.under.children, ...hud.stack.over.children];
  if (holders.length !== 1) throw new Error(`${holders.length} holders`);
  return holders[0]!;
}

/** The holder of the element clips of `type`, when it is the only look drawn (with `changes`). */
function holderOf(type: ElementClipType, change: ClipChange = {}): Container {
  return soloHolder(hudOf(soloLookOf([type], { [type]: change })));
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

  it('draws the Showcase leaderboard stretched into its 315 by 408 box, inside it', () => {
    // A style that scales (leaderboard.avatar, natural 340 by 440) is placed in its box, not laid
    // out across it: the leaderboard is sized freely, so the box is filled to its edges.
    const rect = { x: 0, y: 350, width: 315, height: 408 };
    for (const { width, height } of OUTPUT_RESOLUTIONS) {
      const s = height / 1080;
      const placed = placeInBox(
        { frameWidth: width, frameHeight: height, rect, anchor: 'auto', rotation: 0 },
        { width: 340, height: 440 },
        false,
      );
      expect(placed.x).toBeCloseTo(0, 9);
      expect(placed.y).toBeCloseTo(350 * s, 9);
      expect(340 * placed.scaleX).toBeCloseTo(315 * s, 9);
      expect(440 * placed.scaleY).toBeCloseTo(408 * s, 9);
      // About 0.927 either way: a 0.1 % stretch, not a visible one.
      expect(placed.scaleX / placed.scaleY).toBeCloseTo(1, 2);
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

describe('the HUD from element clips', () => {
  it('moves, scales, turns and fades a widget as its clip says', async () => {
    const change = { rect: { x: 40, y: 600, width: 300, height: 198 }, rotation: 90, opacity: 0.5 };
    const hud = hudOf(soloLookOf(['judgements'], { judgements: change }));
    const holder = soloHolder(hud);
    expect(holder.scale.x).toBeCloseTo(1.5, 9);
    expect(holder.scale.y).toBeCloseTo(1.5, 9);
    expect(holder.rotation).toBeCloseTo(Math.PI / 2, 9);
    expect(holder.alpha).toBe(0.5);
    // Its texts are drawn for the size they are shown at.
    // A pack draws once its resources (none, for this one) have settled.
    await nextTurn();
    hud.update(STATE, 0);
    expect(texts(holder)[0]!.resolution).toBeCloseTo(1.5, 9);
    // The other looks are as their clips have them.
    const keys = holderOf('keys');
    expect([keys.x, keys.y, keys.scale.x, keys.rotation, keys.alpha]).toEqual([1832, 380, 1, 0, 1]);
  });

  it("moves and scales the skin's elements from where the skin puts them", () => {
    const countdown = holderOf('countdown', { rect: { x: 100, y: 100, width: 520, height: 300 } });
    // Its natural box (the number and the bar) is 260 x 94 skin pixels about the middle, from
    // 42 above it; its centre goes to the rectangle's.
    const skinScale = 1080 / 768;
    expect(countdown.scale.x).toBeCloseTo(300 / (94 * skinScale), 9);
    expect(countdown.x).toBeCloseTo(360, 9);
    expect(countdown.y).toBeCloseTo(250, 9);
    expect(countdown.pivot.x).toBeCloseTo(960, 9);
    expect(countdown.pivot.y).toBeCloseTo((384 - 42 + 47) * skinScale, 9);
  });

  it('turns a skin element without a rectangle about its own place, at any size of the frame', () => {
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
    ] as const) {
      const hud = new Hud(
        TEXTURES,
        defaultSkinIni(),
        WINDOWS,
        soloLookOf(['countdown'], { countdown: { rotation: 180 } }),
      );
      const frame = computeLayout(width, height);
      hud.layout({ frame, resolution: 1 });
      hud.update({ ...STATE, widgets: null }, 0);
      const holder = soloHolder(hud);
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

  it('stacks the looks in the order of the tracks, those under the playfield’s behind it', () => {
    const timeline = newTimeline();
    const playfield = timeline.video.findIndex((entry) =>
      entry.clips.some((clip) => clip.kind === 'playfield'),
    );
    const plain = hudOf(hudLookOf(timeline));
    plain.stack.splitAt(playfield);
    const looks = hudLookOf(timeline).looks!;
    expect(plain.stack.under.children).toHaveLength(0);
    // Every look has a holder in front, and the ones with an underlay another.
    expect(plain.stack.over.children.length).toBeGreaterThanOrEqual(looks.length);
    // The key overlay's track moved under the playfield's: its look goes behind it.
    const keysTrack = elementClipsOf(timeline).find((clip) => clip.type === 'keys')!;
    const track = timeline.video.find((entry) => entry.clips.some((c) => c.id === keysTrack.id))!;
    const moved = applyEdit(
      timeline,
      { op: 'moveTracks', tracks: [track.id], index: 0, group: null },
      editContext(),
    );
    if (!moved.ok) throw new Error(moved.reason);
    const lowered = hudOf(hudLookOf(moved.timeline));
    lowered.stack.splitAt(playfield + 1);
    expect(lowered.stack.under.children).toHaveLength(1);
    expect(lowered.stack.over.children).toHaveLength(plain.stack.over.children.length - 1);
  });

  it("draws a style it does not know in its type's default", () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const look = soloLookOf(['pp'], { pp: { styleId: 'builtin:pp.neon', options: { glow: 3 } } });
    const hud = hudOf(look);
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
    expect(texts(soloHolder(hud))).toEqual([]);
  });

  it('takes new places without making the parts again, and only when nothing else changed', () => {
    const timeline = newTimeline();
    const hud = hudOf(hudLookOf(timeline));
    const key = partOf(timeline, 'pp');
    const holder = hud.stack.over.children.find((child) => child.x === 1710)!;
    const moved = withChanges(timeline, {
      pp: { rect: { x: 100, y: 100, width: 380, height: 80 } },
    });
    expect(hud.retarget(hudLookOf(moved))).toBe(true);
    hud.update({ ...STATE, widgets: null }, 16);
    expect(holder.position.x).toBeCloseTo(100);
    expect(holder.scale.x).toBeCloseTo(2);
    expect(hud.drawn(FRAME).find((entry) => entry.id === key)!.box.x).toBeCloseTo(100);
    // Another style option is another look: the parts are made again.
    const restyled = withChanges(timeline, { pp: { options: { showFc: false } } });
    expect(hud.retarget(hudLookOf(restyled))).toBe(false);
    // Another theme is another look too: it is each clip's own.
    const themed = withChanges(timeline, {
      pp: { theme: { ...CLASSIC_THEME, accent: '#123456' } },
    });
    expect(hud.retarget(hudLookOf(themed))).toBe(false);
  });

  it('gives each look’s box in reference pixels, the skin’s by where the skin draws it', () => {
    const frame = computeLayout(1280, 720);
    const timeline = newTimeline();
    const hud = hudOf(hudLookOf(timeline));
    // A widget's box is its style's own place; a clip's box replaces it.
    expect(hud.boxes(frame).get(keyOf(timeline, 'pp'))).toEqual({
      x: 1710,
      y: 134,
      width: 190,
      height: 40,
    });
    const placed = hudOf(
      soloLookOf(['score'], { score: { rect: { x: 1500, y: 0, width: 999, height: 60 } } }),
    );
    const [score] = placed.drawn(FRAME);
    // Its height is the rectangle's, its width the skin's (none here: no digits are loaded), and
    // it stays aligned by its right edge.
    expect(score!.box.height).toBe(60);
    expect(score!.box.x + score!.box.width).toBeCloseTo(1500 + 999);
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
  const frame = FRAME;
  const timeline = newTimeline();
  const PP = partOf(timeline, 'pp');

  /** What the time line shows of a clip of the look `look`. */
  const shownClip = (
    look: string,
    placement: Placement,
    opacity = placement.opacity,
  ): ElementShown => {
    // `look` is a part's key: the look's key and the track it is on.
    const at = look.lastIndexOf('@');
    return {
      look: look.slice(0, at),
      track: Number(look.slice(at + 1)),
      anchor: 'auto',
      placement,
      opacity,
      clock: null,
    };
  };

  /** A HUD of the default looks over a time line that shows `at(time)`. */
  function followed(at: (time: number | null) => ReadonlyMap<string, ElementShown> | null): Hud {
    return hudOf(hudLookOf(timeline, { shown: at }));
  }
  const drawnOf = (hud: Hud, key: string) =>
    hud.drawn(frame).find((element) => element.id === key)!;

  it('draws an element where its clip puts it, and hides the ones without a clip', () => {
    const shown = new Map<string, ElementShown>([
      [
        'pp-1',
        shownClip(
          PP,
          {
            ...REST,
            rect: { x: 100, y: 200, width: 300, height: 60 },
            position: [40, -20],
            scale: 2,
          },
          0.5,
        ),
      ],
    ]);
    const hud = followed(() => shown);
    const pp = drawnOf(hud, PP);
    // The clip's box, scaled by 2 about its centre (250, 230) and moved by (40, -20).
    expect(pp.box.width).toBeCloseTo(600);
    expect(pp.box.height).toBeCloseTo(120);
    expect(pp.box.x + pp.box.width / 2).toBeCloseTo(290);
    expect(pp.box.y + pp.box.height / 2).toBeCloseTo(210);
    expect(pp.opacity).toBe(0.5);
    expect(pp.visible).toBe(true);
    // A look the time line has no clip of there is not drawn.
    expect(drawnOf(hud, partOf(timeline, 'judgements')).visible).toBe(false);
  });

  it('follows the clip’s turn, and takes the style’s box for a clip without one', () => {
    const shown = new Map([['pp-1', shownClip(PP, { ...REST, rotation: 10 })]]);
    const pp = drawnOf(
      followed(() => shown),
      PP,
    );
    // The style's box (1710, 134, 190x40), turned by the clip's 10 degrees about its centre.
    expect(pp.box.x).toBeCloseTo(1710);
    expect(pp.box.y).toBeCloseTo(134);
    expect(pp.box.width).toBeCloseTo(190);
    expect(pp.box.height).toBeCloseTo(40);
    expect(pp.rotation).toBeCloseTo(10);
  });

  it('draws nothing where the time line has nothing to say, or when the look has no time line', () => {
    const { shown: _shown, ...without } = hudLookOf(timeline);
    const bare = new Hud(TEXTURES, defaultSkinIni(), WINDOWS, without);
    for (const hud of [followed(() => null), bare]) {
      hud.layout({ frame, resolution: 1 });
      hud.update({ ...STATE, widgets: null }, 0);
      expect(hud.drawn(frame).every((element) => !element.visible)).toBe(true);
    }
  });

  it('keeps the box the studio works the clips’ places out of (`boxes`) the style’s', () => {
    const shown = new Map([['pp-1', shownClip(PP, { ...REST, position: [500, 0] })]]);
    const hud = followed(() => shown);
    expect(hud.boxes(frame).get(PP.slice(0, PP.lastIndexOf('@')))).toEqual({
      x: 1710,
      y: 134,
      width: 190,
      height: 40,
    });
    expect(drawnOf(hud, PP).box.x).toBeCloseTo(2210);
  });

  it('moves the part it placed, and hides it when the clip is gone', () => {
    let shown: ReadonlyMap<string, ElementShown> | null = new Map([
      ['pp-1', shownClip(PP, { ...REST, position: [100, 50] })],
    ]);
    const hud = followed(() => shown);
    const at = drawnOf(hud, PP).box.x;
    shown = new Map([['pp-1', shownClip(PP, { ...REST, position: [300, 50] })]]);
    hud.update({ ...STATE, widgets: null }, 16);
    expect(drawnOf(hud, PP).box.x).toBeCloseTo(at + 200);
    shown = null;
    hud.update({ ...STATE, widgets: null }, 32);
    expect(drawnOf(hud, PP).visible).toBe(false);
  });

  it('draws, of two clips of one look, the one in front', () => {
    const shown = new Map([
      ['pp-1', shownClip(PP, { ...REST, position: [100, 0] })],
      ['pp-2', shownClip(PP, { ...REST, position: [300, 0] })],
    ]);
    expect(
      drawnOf(
        followed(() => shown),
        PP,
      ).box.x,
    ).toBeCloseTo(2010);
  });
});

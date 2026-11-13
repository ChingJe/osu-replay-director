import { defaultLayout } from '@ord/core';
import type { LayoutRect, VideoLayout } from '@ord/core';
import { drawOrder, framePlanAt } from '@ord/core/edit';
import type { ClipLayer, EditTimeline, FramePlan, VideoClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { hitsAt, pickTargets } from '../src/studio/monitor/monitor-pick.ts';
import type { PickSurface, PickTarget } from '../src/studio/monitor/monitor-pick.ts';
import { elementNames } from '../src/studio/timeline/labels.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

/** The video time of the play's first moments: the play, the HUD and the widgets are all there. */
const T = 12_000;

const NO_SURFACE: PickSurface = { alphaAt: () => null, textLines: () => null };

/** Everything drawn has a place: the skin's elements have none of their own, so they are given one. */
function rectsOf(layout: VideoLayout): Map<string, LayoutRect> {
  return new Map<string, LayoutRect>([
    ...layout.elements.map((e): [string, LayoutRect] => [
      e.id,
      e.rect ?? { x: 100, y: 800, width: 300, height: 100 },
    ]),
    // After the elements: the playfield element has this name too.
    ['playfield', { x: 384, y: 126, width: 1152, height: 864 }],
  ]);
}

/** The frame plan of `world` at `at`. */
function planOf({ layout, timeline }: World, at: number, preview: boolean): FramePlan {
  return framePlanAt(
    {
      timeline,
      facts: FACTS,
      preview,
      frameMs: 1000 / 60,
      elements: new Map(layout.elements.map((e) => [e.id, { type: e.type, asset: null }])),
      offline: new Map(),
      resolvedRects: rectsOf(layout),
      range: null,
    },
    at,
    at,
  );
}

interface World {
  layout: VideoLayout;
  timeline: EditTimeline;
}

/** The default time line without its background track (the picks of the other layers are tested here). */
function world(): World {
  const layout = defaultLayout();
  const timeline = newTimeline(layout, FACTS);
  timeline.video = timeline.video.filter((track) => track.id !== 'background');
  return { layout, timeline };
}

function clipOfElement(timeline: EditTimeline, id: string): VideoClip & { kind: 'element' } {
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.elementId === id) return clip;
    }
  }
  throw new Error(`No clip of ${id}`);
}

/** The picks of the frame at `at`; `edit` may change the plan first (a layer the real plan does not make here). */
function targetsOf(
  w: World,
  at = T,
  preview = true,
  edit: (plan: FramePlan) => FramePlan = (plan) => plan,
): PickTarget[] {
  return pickTargets({
    plan: edit(planOf(w, at, preview)),
    timeline: w.timeline,
    names: elementNames(w.layout),
    resolvedRects: rectsOf(w.layout),
  });
}

/** `plan` with the layer of clip `clipId` made by `change`. */
function withLayer(
  plan: FramePlan,
  clipId: string,
  change: (layer: ClipLayer) => ClipLayer,
): FramePlan {
  return {
    ...plan,
    layers: plan.layers.map((layer) =>
      'clipId' in layer && layer.clipId === clipId ? change(layer) : layer,
    ),
  };
}

const ids = (targets: readonly PickTarget[]): string[] => targets.map((t) => t.clipId);

describe('the layers a click can pick', () => {
  it('are in the draw order front to back, and the play fills the frame', () => {
    const w = world();
    const targets = targetsOf(w);
    // Every track above Main is drawn after it: the play is the last in the list.
    expect(targets.at(-1)!.clipId).toBe('playfield-1');
    expect(targets.at(-1)!.kind).toBe('play');
    expect(targets.at(-1)!.shown).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(targets.at(-1)!.tag).toBe('PLAY');
    expect(targets.at(-1)!.trackLabel).toBe('V1');
    const order = drawOrder(w.timeline).reverse();
    const trackIds = targets.map((t) => t.trackId);
    expect(trackIds).toEqual(
      order.map((i) => w.timeline.video[i]!.id).filter((id) => trackIds.includes(id)),
    );
  });

  it('follow a track’s priority, not only its place in the list', () => {
    const w = world();
    const before = ids(targetsOf(w));
    // The playfield drawn in front of everything else.
    w.timeline.video[0]!.priority = 5;
    const after = ids(targetsOf(w));
    expect(before.at(-1)).toBe('playfield-1');
    expect(after[0]).toBe('playfield-1');
    // A priority below zero sends a track behind the rest.
    const w2 = world();
    // The track under the cards: the last that draws at this time.
    const top = w2.timeline.video.at(-2)!;
    top.priority = -3;
    expect(ids(targetsOf(w2)).at(-1)).toBe(top.clips[0]!.id);
  });

  it('leave out a layer at 0.5 % or less of opacity', () => {
    const w = world();
    const pp = clipOfElement(w.timeline, 'pp');
    pp.transform.opacity.value = 0.004;
    expect(ids(targetsOf(w))).not.toContain(pp.id);
    pp.transform.opacity.value = 0.006;
    expect(ids(targetsOf(w))).toContain(pp.id);
    // The group’s opacity multiplies in.
    const w2 = world();
    const group = w2.timeline.groups.find((g) => g.kind === 'video' && g.id === 'widgets')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    group.adjust.opacity.value = 0.004;
    expect(ids(targetsOf(w2))).not.toContain(clipOfElement(w2.timeline, 'pp').id);
  });

  it('are listed but cannot be hit on a locked track or in a locked group', () => {
    const w = world();
    const pp = clipOfElement(w.timeline, 'pp');
    const point = { x: 1800, y: 150 };
    expect(ids(hitsAt(targetsOf(w), point, NO_SURFACE))).toContain(pp.id);
    const track = w.timeline.video.find((t) => t.clips.some((c) => c.id === pp.id))!;
    track.locked = true;
    const locked = targetsOf(w);
    expect(locked.find((t) => t.clipId === pp.id)!.locked).toBe(true);
    expect(ids(hitsAt(locked, point, NO_SURFACE))).not.toContain(pp.id);
    track.locked = false;
    w.timeline.groups.find((g) => g.id === track.group)!.locked = true;
    expect(ids(hitsAt(targetsOf(w), point, NO_SURFACE))).not.toContain(pp.id);
  });

  it('leave out a hidden track in the preview and keep it for the export', () => {
    const w = world();
    const track = w.timeline.video.find((t) => t.clips.some((c) => c.id.startsWith('element-16')))!;
    track.hidden = true;
    expect(ids(targetsOf(w, T, true))).not.toContain(track.clips[0]!.id);
    expect(ids(targetsOf(w, T, false))).toContain(track.clips[0]!.id);
  });
});

describe('the box a layer has after its transform', () => {
  it('is turned, scaled and moved about its centre', () => {
    const w = world();
    const pp = clipOfElement(w.timeline, 'pp');
    // 190×40 at (1710, 134): centre (1805, 154).
    pp.transform.rotation.value = 90;
    pp.transform.scale.value = 2;
    pp.transform.position.value = [-100, 50];
    const target = targetsOf(w).find((t) => t.clipId === pp.id)!;
    // Turned a quarter: 380 wide becomes 80 across and 380 down, about (1705, 204).
    const xs = target.quad.map((p) => Math.round(p.x));
    const ys = target.quad.map((p) => Math.round(p.y));
    expect(Math.min(...xs)).toBe(1665);
    expect(Math.max(...xs)).toBe(1745);
    expect(Math.min(...ys)).toBe(14);
    expect(Math.max(...ys)).toBe(394);
    expect(hitsAt([target], { x: 1705, y: 30 }, NO_SURFACE)).toHaveLength(1);
    // Where the unturned box was, there is nothing now.
    expect(hitsAt([target], { x: 1895, y: 154 }, NO_SURFACE)).toHaveLength(0);
  });

  it('leaves out what the crop takes away', () => {
    const w = world();
    const pp = clipOfElement(w.timeline, 'pp');
    pp.transform.crop.value = [0.5, 0, 0, 0];
    const target = targetsOf(w).find((t) => t.clipId === pp.id)!;
    expect(target.shown).toEqual({ x: 1805, y: 134, width: 95, height: 40 });
    expect(hitsAt([target], { x: 1720, y: 150 }, NO_SURFACE)).toHaveLength(0);
    expect(hitsAt([target], { x: 1850, y: 150 }, NO_SURFACE)).toHaveLength(1);
  });

  it('follows the group’s scale and turn about the pivot', () => {
    const w = world();
    const group = w.timeline.groups.find((g) => g.id === 'widgets')!;
    if (group.kind !== 'video') throw new Error('video group expected');
    group.adjust.scale.value = 1.5;
    group.adjust.rotation.value = 20;
    const pp = clipOfElement(w.timeline, 'pp');
    const target = targetsOf(w).find((t) => t.clipId === pp.id)!;
    const plan = planOf(w, T, true);
    const layer = plan.layers.find((l) => l.kind === 'element' && l.clipId === pp.id)!;
    if (layer.kind !== 'element' || layer.placement.group === null) throw new Error('grouped');
    const { pivot, scale, rotation } = layer.placement.group;
    const radians = (rotation * Math.PI) / 180;
    // The centre of pp goes to pivot + scale·R·(centre − pivot).
    const dx = 1805 - pivot[0];
    const dy = 154 - pivot[1];
    const expectX = pivot[0] + scale * (Math.cos(radians) * dx - Math.sin(radians) * dy);
    const expectY = pivot[1] + scale * (Math.sin(radians) * dx + Math.cos(radians) * dy);
    const centre = {
      x: target.quad.reduce((sum, p) => sum + p.x, 0) / 4,
      y: target.quad.reduce((sum, p) => sum + p.y, 0) / 4,
    };
    expect(centre.x).toBeCloseTo(expectX, 6);
    expect(centre.y).toBeCloseTo(expectY, 6);
    expect(hitsAt([target], centre, NO_SURFACE)).toHaveLength(1);
  });
});

const corners = (target: PickTarget): [number, number][] =>
  target.quad.map((p): [number, number] => [
    Math.round(p.x * 1e6) / 1e6,
    Math.round(p.y * 1e6) / 1e6,
  ]);

describe('the layers as the compositor draws them', () => {
  it('turns a play about the centre of its clip’s rectangle, over the whole frame', () => {
    const w = world();
    const play = w.timeline.video[0]!.clips.find((c) => c.kind === 'playfield')!;
    play.transform.rect = { x: 400, y: 300, width: 200, height: 100 };
    play.transform.rotation.value = 90;
    const target = targetsOf(w).find((t) => t.clipId === play.id)!;
    // The frame's corners turned a quarter about (500, 350), the rectangle's centre.
    expect(corners(target)).toEqual([
      [850, -150],
      [850, 1770],
      [-230, 1770],
      [-230, -150],
    ]);
    // Not turned about the frame's centre, which would leave the picture centred on it.
    expect(target.quad[0].x).not.toBeCloseTo(1500, 0);
  });

  it('crops a play by fractions of the whole frame, not of its rectangle', () => {
    const w = world();
    const play = w.timeline.video[0]!.clips.find((c) => c.kind === 'playfield')!;
    play.transform.rect = { x: 400, y: 300, width: 200, height: 100 };
    play.transform.crop.value = [0.5, 0, 0, 0];
    const target = targetsOf(w).find((t) => t.clipId === play.id)!;
    expect(target.shown).toEqual({ x: 960, y: 0, width: 960, height: 1080 });
  });

  it('turns a failure effect about its rectangle, or the playfield when it has none', () => {
    const w = world();
    const play = w.timeline.video[0]!.clips.find((c) => c.kind === 'playfield')!;
    const asFail = (placement: Partial<Extract<ClipLayer, { kind: 'fail' }>['placement']>) =>
      targetsOf(w, T, true, (plan) =>
        withLayer(plan, play.id, (layer) => {
          if (layer.kind !== 'play') return layer;
          return {
            kind: 'fail',
            clipId: layer.clipId,
            track: layer.track,
            style: 'classic',
            progress: 0.5,
            placement: { ...layer.placement, ...placement },
          };
        }),
      ).find((t) => t.clipId === play.id)!;
    // No rectangle: about the playfield's centre (960, 558), so a quarter turn moves the corner
    // (0, 0) to (960 + 558, 558 − 960).
    const bare = asFail({ rotation: 90 });
    expect(bare.kind).toBe('fail');
    expect(corners(bare)[0]).toEqual([1518, -402]);
    // With a rectangle: about its centre.
    const placed = asFail({ rotation: 90, rect: { x: 400, y: 300, width: 200, height: 100 } });
    expect(corners(placed)[0]).toEqual([850, -150]);
  });

  it('turns a card about the frame’s centre', () => {
    const w = world();
    const card = w.timeline.video
      .find((track) => track.id === 'cards')!
      .clips.find((c) => c.kind === 'scene')!;
    card.transform.rotation.value = 90;
    const target = targetsOf(w, card.start + 100).find((t) => t.clipId === card.id)!;
    expect(target.kind).toBe('scene');
    // (0, 0) is (-960, -540) from the centre; a quarter turn makes it (540, -960).
    expect(corners(target)[0]).toEqual([1500, -420]);
  });

  it('takes the opacity the plan gives a layer, and leaves out what is under 0.5 %', () => {
    const w = world();
    const play = w.timeline.video[0]!.clips.find((c) => c.kind === 'playfield')!;
    const pp = clipOfElement(w.timeline, 'pp');
    const has = (targets: readonly PickTarget[], id: string) => ids(targets).includes(id);
    const faded = (id: string, opacity: number) =>
      targetsOf(w, T, true, (plan) =>
        withLayer(plan, id, (layer) => ({
          ...layer,
          placement: { ...layer.placement, opacity },
        })),
      );
    expect(has(faded(play.id, 0.004), play.id)).toBe(false);
    expect(has(faded(play.id, 0.5), play.id)).toBe(true);
    // An element's fades are in its placement's opacity.
    expect(has(faded(pp.id, 0.004), pp.id)).toBe(false);
    expect(has(faded(pp.id, 0.01), pp.id)).toBe(true);
  });
});

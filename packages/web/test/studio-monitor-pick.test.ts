/**
 * What a click on the monitor picks: the layers of the frame plan in their real draw order, the
 * box each one's transform and its group's give it, the shape that counts, the opacity floor, the
 * locked tracks, and the way a repeated click goes deeper.
 */
import { addCustomElement, setOption } from '../src/studio/layout-edit.ts';
import { defaultLayout } from '@ord/core';
import type { LayoutRect, VideoLayout } from '@ord/core';
import { drawOrder, framePlanAt, reconcileElementClips } from '@ord/core/edit';
import type { EditTimeline, FramePlan, VideoClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { chooseHit, hitsAt, pickTargets } from '../src/studio/monitor-pick.ts';
import type { LastPick, PickSurface, PickTarget } from '../src/studio/monitor-pick.ts';
import { elementNames } from '../src/studio/timeline/labels.ts';
import { FACTS, newTimeline } from './project-fixtures.ts';

/** The video time of the play's first moments: the play, the HUD and the widgets are all there. */
const T = 12_000;

const NO_SURFACE: PickSurface = { alphaAt: () => null, textLines: () => null };

/** Everything drawn has a place: the skin's elements have none of their own, so they are given one. */
function rectsOf(layout: VideoLayout): Map<string, LayoutRect> {
  return new Map<string, LayoutRect>([
    ['playfield', { x: 384, y: 126, width: 1152, height: 864 }],
    ...layout.elements.map((e): [string, LayoutRect] => [
      e.id,
      e.rect ?? { x: 100, y: 800, width: 300, height: 100 },
    ]),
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
    },
    at,
    at,
  );
}

interface World {
  layout: VideoLayout;
  timeline: EditTimeline;
}

function world(): World {
  const layout = defaultLayout();
  return { layout, timeline: newTimeline(layout, FACTS) };
}

/** A world with a custom element of `type` (and its clip, on a track of its own above the rest). */
function withElement(type: 'image' | 'text' | 'video', rect: LayoutRect): World & { id: string } {
  const base = world();
  const added = addCustomElement(base.layout, type)!;
  const layout = setOption(added.layout, added.id, 'file', 'a'.repeat(64));
  const timeline = reconcileElementClips(base.timeline, layout, base.layout);
  const found = clipOfElement(timeline, added.id);
  found.transform.rect = rect;
  return { layout, timeline, id: added.id };
}

function clipOfElement(timeline: EditTimeline, id: string): VideoClip & { kind: 'element' } {
  for (const track of timeline.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'element' && clip.elementId === id) return clip;
    }
  }
  throw new Error(`No clip of ${id}`);
}

/** The picks of the frame at `at`. */
function targetsOf(w: World, at = T, preview = true): PickTarget[] {
  return pickTargets({
    plan: planOf(w, at, preview),
    timeline: w.timeline,
    names: elementNames(w.layout),
    resolvedRects: rectsOf(w.layout),
  });
}

const ids = (targets: readonly PickTarget[]): string[] => targets.map((t) => t.clipId);

describe('the layers a click can pick', () => {
  it('are in the draw order front to back, and the play fills the frame', () => {
    const w = world();
    const targets = targetsOf(w);
    // Every track above Main is drawn after it: the play is the last in the list.
    expect(targets.at(-1)!.clipId).toBe('gameplay-1');
    expect(targets.at(-1)!.kind).toBe('play');
    expect(targets.at(-1)!.shown).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
    expect(targets.at(-1)!.tag).toBe('GAME');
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
    // Main drawn in front of everything else.
    w.timeline.video[0]!.priority = 5;
    const after = ids(targetsOf(w));
    expect(before.at(-1)).toBe('gameplay-1');
    expect(after[0]).toBe('gameplay-1');
    // A priority below zero sends a track behind the rest.
    const w2 = world();
    const top = w2.timeline.video.at(-1)!;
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

describe('the shape that counts as being on a layer', () => {
  const frame: LayoutRect = { x: 100, y: 100, width: 400, height: 300 };

  it('is the content for a picture: a border-only one is empty inside', () => {
    const w = withElement('image', frame);
    const border: PickSurface = {
      alphaAt: ({ x, y, width, height }) => {
        const [u, v] = [x / width, y / height];
        return u < 0.1 || u > 0.9 || v < 0.1 || v > 0.9 ? 1 : 0;
      },
      textLines: () => null,
    };
    const targets = targetsOf(w);
    const pick = (x: number, y: number) => ids(hitsAt(targets, { x, y }, border));
    // The middle goes to the play beneath; the edge is the picture.
    expect(pick(300, 250)).not.toContain(w.id);
    expect(pick(300, 250)).toContain('gameplay-1');
    const edge = pick(110, 250);
    expect(edge[0]).toBe(clipOfElement(w.timeline, w.id).id);
    // A picture that is not loaded counts as its whole box.
    expect(ids(hitsAt(targets, { x: 300, y: 250 }, NO_SURFACE))[0]).toBe(
      clipOfElement(w.timeline, w.id).id,
    );
    // 10 % of opacity counts, less does not.
    const faint = (alpha: number): PickSurface => ({
      alphaAt: () => alpha,
      textLines: () => null,
    });
    expect(ids(hitsAt(targets, { x: 300, y: 250 }, faint(0.1)))[0]).toBe(
      clipOfElement(w.timeline, w.id).id,
    );
    expect(ids(hitsAt(targets, { x: 300, y: 250 }, faint(0.09)))[0]).not.toBe(
      clipOfElement(w.timeline, w.id).id,
    );
  });

  it('asks the picture at the point of its own box, whatever its transform does to it', () => {
    const w = withElement('video', frame);
    const clip = clipOfElement(w.timeline, w.id);
    clip.transform.scale.value = 2;
    const asked: [number, number][] = [];
    const surface: PickSurface = {
      alphaAt: ({ x, y, width, height }) => {
        asked.push([x / width, y / height]);
        return 1;
      },
      textLines: () => null,
    };
    // The box is 800×600 drawn about (300, 250): its top left is at (-100, -50).
    hitsAt(targetsOf(w), { x: 300, y: 250 }, surface);
    expect(asked.at(-1)![0]).toBeCloseTo(0.5, 9);
    expect(asked.at(-1)![1]).toBeCloseTo(0.5, 9);
    asked.length = 0;
    hitsAt(targetsOf(w), { x: -100 + 80, y: -50 + 60 }, surface);
    expect(asked.at(-1)![0]).toBeCloseTo(0.1, 9);
    expect(asked.at(-1)![1]).toBeCloseTo(0.1, 9);
  });

  it('is the union of the lines of a text, 4 pixels out, between the words too', () => {
    const w = withElement('text', frame);
    const lines: LayoutRect[] = [
      { x: 20, y: 100, width: 100, height: 40 },
      { x: 20, y: 140, width: 60, height: 40 },
    ];
    const surface: PickSurface = { alphaAt: () => null, textLines: () => lines };
    const textId = clipOfElement(w.timeline, w.id).id;
    const targets = targetsOf(w);
    const pick = (x: number, y: number) => ids(hitsAt(targets, { x, y }, surface))[0];
    // Box top left (100, 100): the first line spans x 120–220, y 200–240.
    expect(pick(170, 220)).toBe(textId);
    expect(pick(120 - 4, 220)).toBe(textId);
    expect(pick(120 - 5, 220)).not.toBe(textId);
    expect(pick(220 + 4, 220)).toBe(textId);
    expect(pick(220 + 5, 220)).not.toBe(textId);
    expect(pick(170, 200 - 4)).toBe(textId);
    expect(pick(170, 200 - 5)).not.toBe(textId);
    // Beside the shorter second line, within 4 of the longer one above, is still the text.
    expect(pick(215, 250)).not.toBe(textId);
    expect(pick(145, 250)).toBe(textId);
  });
});

describe('going deeper on the same spot', () => {
  const targetsAt = (): PickTarget[] => hitsAt(targetsOf(world()), { x: 1800, y: 150 }, NO_SURFACE);

  it('picks the front-most, then the next, and wraps after the last', () => {
    const hits = targetsAt();
    expect(hits.length).toBeGreaterThanOrEqual(2);
    const click = { x: 500, y: 300, alt: false, ctrl: false };
    let last: LastPick | null = null;
    let selected: string[] = [];
    const seen: number[] = [];
    for (let n = 0; n <= hits.length; n++) {
      const index = chooseHit(hits, click, selected, last);
      seen.push(index);
      selected = [hits[index]!.clipId];
      last = { x: click.x, y: click.y, ids: hits.map((h) => h.clipId), index };
    }
    expect(seen).toEqual([...hits.keys(), 0]);
  });

  it('starts again at the front when the pointer is more than 4 pixels away', () => {
    const hits = targetsAt();
    const last: LastPick = { x: 500, y: 300, ids: hits.map((h) => h.clipId), index: 0 };
    const selected = [hits[0]!.clipId];
    const near = { x: 503, y: 302, alt: false, ctrl: false };
    expect(chooseHit(hits, near, selected, last)).toBe(1);
    const far = { x: 503, y: 303, alt: false, ctrl: false };
    expect(chooseHit(hits, far, selected, last)).toBe(0);
  });

  it('does not cycle when something else is selected, for Ctrl, or over other layers', () => {
    const hits = targetsAt();
    const ids2 = hits.map((h) => h.clipId);
    const last: LastPick = { x: 500, y: 300, ids: ids2, index: 0 };
    const spot = { x: 500, y: 300, alt: false, ctrl: false };
    expect(chooseHit(hits, spot, [hits[0]!.clipId, hits[1]!.clipId], last)).toBe(0);
    expect(chooseHit(hits, spot, ['elsewhere'], last)).toBe(0);
    expect(chooseHit(hits, { ...spot, ctrl: true }, [hits[0]!.clipId], last)).toBe(0);
    expect(chooseHit(hits.slice(1), spot, [hits[0]!.clipId], last)).toBe(0);
    expect(chooseHit([], spot, [], last)).toBe(-1);
  });

  it('with Alt picks the layer directly beneath the selected one', () => {
    const hits = targetsAt();
    const alt = { x: 0, y: 0, alt: true, ctrl: false };
    expect(chooseHit(hits, alt, [hits[1]!.clipId], null)).toBe(2 % hits.length);
    expect(chooseHit(hits, alt, [hits.at(-1)!.clipId], null)).toBe(0);
    // Nothing selected, or a clip not under the pointer: the front-most.
    expect(chooseHit(hits, alt, [], null)).toBe(0);
    expect(chooseHit(hits, alt, ['elsewhere'], null)).toBe(0);
  });
});

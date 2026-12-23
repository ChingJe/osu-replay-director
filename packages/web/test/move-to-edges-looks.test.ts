/** `Move to edges` on what a vertical version starts from: the built-in looks and a picture made smaller. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, shapeOfLayoutPreset } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { applyEdit, edgesPlan, elementClipsOf, lookKey } from '@ord/core/edit';
import type { CoveredSides, EditTimeline, ElementClip } from '@ord/core/edit';
import { boundsOverClip } from '../../core/src/edit/clip-bounds.ts';
import { coveredSidesOf } from '../src/geometry/platform-areas.ts';
import { styleDefaultBox } from '../src/render/hud/hud-styles.ts';
import { boundsOf } from '../src/studio/monitor/monitor-pick.ts';
import { rectsOf, targetsOf } from './monitor-fixtures.ts';
import { editContext, newTimeline } from './project-fixtures.ts';
import { PASSED, horizontal, vertical } from './vertical-opening-fixtures.ts';

const LOOKS = BUILTIN_LAYOUT_PRESETS.filter(
  (preset) => shapeOfLayoutPreset(preset) === 'vertical',
).map(({ name }) => name);
const SHRINK = 'Shrink this layout';
const AREAS: [string, CoveredSides][] = [
  ['shorts', coveredSidesOf('shorts')!],
  ['tiktok', coveredSidesOf('tiktok')!],
  ['reels', coveredSidesOf('reels')!],
  ['all', coveredSidesOf('all')!],
  ['numbers of their own', { top: 150, bottom: 290, left: 10, right: 110 }],
];
const SKIP: LayoutRect = { x: 780, y: 1500, width: 300, height: 420 };

/** Where each element without a box of its own is drawn; the skip button as a large one of a skin. */
function boxesOf(timeline: EditTimeline): Map<string, LayoutRect> {
  return new Map(
    elementClipsOf(timeline).flatMap((clip): [string, LayoutRect][] => {
      const box = clip.type === 'skip' ? SKIP : styleDefaultBox(clip, 'vertical');
      return box === null ? [] : [[lookKey(clip), box]];
    }),
  );
}

const contextOf = (timeline: EditTimeline) => ({
  ...editContext(PASSED),
  resolvedRects: boxesOf(timeline),
});

function pressed(timeline: EditTimeline, covered: CoveredSides): EditTimeline {
  const result = applyEdit(timeline, { op: 'moveToEdges', covered }, contextOf(timeline));
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

const clip = (timeline: EditTimeline, id: string): ElementClip =>
  elementClipsOf(timeline).find((each) => each.id === id)!;
const drawn = (timeline: EditTimeline, id: string) => {
  const { transform, duration } = clip(timeline, id);
  const box = transform.rect ?? boxesOf(timeline).get(lookKey(clip(timeline, id)))!;
  return boundsOverClip(transform, box, duration);
};

const started = new Map<string, Promise<EditTimeline>>();
function startOf(name: string): Promise<EditTimeline> {
  const made =
    started.get(name) ??
    vertical(horizontal(PASSED), PASSED, name).then(({ timeline }) => timeline);
  started.set(name, made);
  return made;
}

const ABOVE = ['map-info-1', 'player-info-1', 'health-1'];
const BELOW = [
  'hit-error-1',
  'judgements-1',
  'keys-1',
  'combo-1',
  'pp-1',
  'accuracy-1',
  'leaderboard-1',
];
/** What stands among the buttons on purpose. */
const AMONG_BUTTONS = ['keys-1', 'strain-graph-1'];

describe.each(AREAS)('for %s', (_, covered) => {
  it.each(LOOKS)('%s has both groups on the lines', async (name) => {
    const before = await startOf(name);
    const plan = edgesPlan(before, covered, boxesOf(before));
    expect(plan).toMatchObject({
      stays: ['strain-graph-1'],
      locked: [],
      beside: AMONG_BUTTONS,
      tooTall: { above: null, below: null },
    });
    const after = pressed(before, covered);
    const top = Math.min(...ABOVE.map((id) => drawn(after, id).top));
    const bottom = Math.max(...BELOW.map((id) => drawn(after, id).bottom));
    expect(top).toBeCloseTo(covered.top, 1);
    expect(Math.abs(bottom - (1920 - covered.bottom))).toBeLessThan(0.5);
    for (const group of [ABOVE, BELOW]) {
      const moves = group.map((id) => drawn(after, id).top - drawn(before, id).top);
      for (const move of moves) expect(move).toBeCloseTo(moves[0]!, 6);
    }
    // Only positions changed, and only of these.
    const still = structuredClone(after);
    for (const each of elementClipsOf(still)) {
      if (![...ABOVE, ...BELOW].includes(each.id)) continue;
      each.transform.position = clip(before, each.id).transform.position;
    }
    expect(still).toEqual(before);
    expect(() => pressed(after, covered)).toThrow('Already at the edges');
  });

  it('a picture made smaller keeps its elements, and its texts go to the lines', async () => {
    const before = await startOf(SHRINK);
    const plan = edgesPlan(before, covered, boxesOf(before));
    expect([...plan.moves.keys()]).toEqual(['vertical-title-text', 'vertical-player-text']);
    const after = pressed(before, covered);
    expect(drawn(after, 'vertical-title-text').top).toBeCloseTo(covered.top, 6);
    expect(drawn(after, 'vertical-player-text').bottom).toBeCloseTo(1920 - covered.bottom, 6);
    expect(() => pressed(after, covered)).toThrow('Already at the edges');
  });
});

it('goes by the boxes the monitor frames', () => {
  const timeline = newTimeline();
  const clips = elementClipsOf(timeline);
  clips.forEach(({ transform }, index) => {
    transform.position.value = [12 * index, -7 * index];
    transform.scale.value = 0.6 + 0.1 * index;
    transform.rotation.value = 23 * index;
    transform.crop.value = [0.1, 0.05 * (index % 5), 0.2, 0.1];
  });
  const targets = targetsOf(timeline).filter(({ kind }) => kind === 'element');
  expect(targets.length).toBeGreaterThan(5);
  const rects = rectsOf(timeline);
  for (const { clipId, quad } of targets) {
    const { transform, duration, ...look } = clips.find(({ id }) => id === clipId)!;
    const mine = boundsOverClip(transform, rects.get(lookKey(look))!, duration);
    const { x, y, width, height } = boundsOf([quad])!;
    expect(mine.left).toBeCloseTo(x, 6);
    expect(mine.top).toBeCloseTo(y, 6);
    expect(mine.right).toBeCloseTo(x + width, 6);
    expect(mine.bottom).toBeCloseTo(y + height, 6);
  }
});

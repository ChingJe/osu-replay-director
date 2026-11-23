/** Elements that are on screen only at times: their clips cover only those times. */
import { describe, expect, it } from 'vitest';
import { playAppearances, unseenSpans } from '../src/edit/appearance.ts';
import { ALWAYS_SEEN } from '../../../test-support/always-seen.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import type { Appearances } from '../src/edit/play-facts.ts';
import { reconcileElementClips } from '../src/edit/reconcile.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { defaultLayout } from '../src/layout/layout.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import { FACTS, facts } from './edit-fixtures.ts';

/** A map with its first object at `first` (AR 9: preempt 600) and the given breaks. */
function map(first: number, breaks: [number, number][] = []): ProcessedBeatmap {
  return {
    hitObjects: [
      { time: first, endTime: first },
      { time: first + 60_000, endTime: first + 60_000 },
    ],
    difficulty: { preempt: 600 },
    breaks: breaks.map(([startTime, endTime]) => ({ startTime, endTime })),
  } as unknown as ProcessedBeatmap;
}

describe('playAppearances', () => {
  it('shows the skip button from the start until the intro’s skip target', () => {
    expect(playAppearances(map(10_000), -1000, 1).skip).toEqual([{ start: -1000, end: 8000 }]);
  });

  it('has no skip button when the play starts at or after the skip target', () => {
    // The target is 8000: a playback that skips the intro starts there.
    expect(playAppearances(map(10_000), 8000, 1).skip).toEqual([]);
    expect(playAppearances(map(10_000), 9000, 1).skip).toEqual([]);
  });

  it('shows the countdown through a long intro and the breaks of at least a second', () => {
    const value = playAppearances(map(10_000, [[30_000, 35_000]]), -1000, 1);
    expect(value.countdown).toEqual([
      { start: -1000, end: 9400 },
      { start: 30_000, end: 35_000 },
    ]);
  });

  it('has no countdown for a short intro and no breaks', () => {
    expect(playAppearances(map(3000), 0, 1).countdown).toEqual([]);
  });
});

/** A play of 60 s starting at beatmap 1000, so the playfield clip is video 10 000–70 000. */
const APPEARS: Appearances = {
  skip: [{ start: 1000, end: 5000 }],
  countdown: [
    { start: 1000, end: 3000 },
    { start: 20_000, end: 25_000 },
  ],
};

const clipsOf = (timeline: EditTimeline, elementId: string): ElementClip[] =>
  timeline.video.flatMap((track) =>
    track.clips.filter(
      (clip): clip is ElementClip => clip.kind === 'element' && clip.elementId === elementId,
    ),
  );
const spans = (clips: ElementClip[]) =>
  clips.map((clip) => [clip.start, clip.start + clip.duration]);

function build(layout: VideoLayout, appears: Appearances) {
  const timeline = buildEditTimeline({
    rules: structuredClone(DEFAULT_TIMELINE_RULES),
    layout,
    tracks: null,
    facts: { ...FACTS, appears },
  });
  expect(editTimelineProblem(timeline, { layout, assets: [] })).toBeNull();
  return timeline;
}

describe('the clips of elements seen only at times', () => {
  it('lays the skip button and the countdown only over the times the play shows them', () => {
    const timeline = build(defaultLayout(), APPEARS);
    expect(spans(clipsOf(timeline, 'skip'))).toEqual([[10_000, 14_000]]);
    expect(spans(clipsOf(timeline, 'countdown'))).toEqual([
      [10_000, 12_000],
      [29_000, 34_000],
    ]);
  });

  it('keeps every other element over the whole play', () => {
    const timeline = build(defaultLayout(), APPEARS);
    for (const element of defaultLayout().elements) {
      if (element.type === 'playfield' || !element.visible || element.id in APPEARS) continue;
      if (element.type === 'skip' || element.type === 'countdown') continue;
      expect(spans(clipsOf(timeline, element.id)), element.id).toEqual([[10_000, 70_000]]);
    }
  });

  it('gives an element that is never seen no track at all', () => {
    const timeline = build(defaultLayout(), { skip: [], countdown: [] });
    expect(timeline.video.map((track) => track.name)).not.toContain('Skip button');
    expect(timeline.video.map((track) => track.name)).not.toContain('Countdown');
    expect(clipsOf(timeline, 'skip')).toEqual([]);
    expect(clipsOf(timeline, 'countdown')).toEqual([]);
  });

  it('follows the rate of the play when it is not 1', () => {
    const rate = facts({ clockRate: 2 }, { appears: APPEARS });
    const timeline = buildEditTimeline({
      rules: structuredClone(DEFAULT_TIMELINE_RULES),
      layout: defaultLayout(),
      tracks: null,
      facts: rate,
    });
    // 4000 beatmap ms of skip at twice the speed: 2000 video ms.
    const [skip] = clipsOf(timeline, 'skip');
    expect(skip!.duration).toBeCloseTo(2000, 6);
  });

  it('leaves out a stretch shorter than the shortest clip', () => {
    const timeline = build(defaultLayout(), { skip: [{ start: 1000, end: 1050 }] });
    expect(clipsOf(timeline, 'skip')).toEqual([]);
  });

  it('lays the same clips on an element shown later by the layout', () => {
    const hidden = defaultLayout();
    const before: VideoLayout = {
      ...hidden,
      elements: hidden.elements.map((element) =>
        element.id === 'skip' ? { ...element, visible: false } : element,
      ),
    };
    const timeline = build(before, APPEARS);
    expect(clipsOf(timeline, 'skip')).toEqual([]);
    const next = reconcileElementClips(timeline, hidden, before, APPEARS);
    expect(spans(clipsOf(next, 'skip'))).toEqual([[10_000, 14_000]]);
    // Without the facts' times it is laid over the whole play, as before.
    const whole = reconcileElementClips(timeline, hidden, before, ALWAYS_SEEN);
    expect(spans(clipsOf(whole, 'skip'))).toEqual([[10_000, 70_000]]);
  });
});

describe('unseenSpans', () => {
  const layout = defaultLayout();
  const timeline = build(layout, APPEARS);
  /** `clip` moved to `start` and made `duration` long, still reading the replay level with the playfield (rate 1). */
  const whole = (clip: ElementClip, start: number, duration: number): ElementClip => ({
    ...clip,
    start,
    duration,
    replay: clip.replay === null ? null : { inPoint: clip.replay.inPoint + (start - clip.start) },
  });
  const [skip] = clipsOf(timeline, 'skip');

  it('is nothing for a clip that is exactly where its element is seen', () => {
    expect(unseenSpans(timeline, skip!, APPEARS.skip)).toEqual([]);
  });

  it('is the rest of a longer clip, before, between and after the seen times', () => {
    const [countdown] = clipsOf(timeline, 'countdown');
    // Seen at video 10 000–12 000 and 29 000–34 000; the clip is stretched over 9 000–40 000.
    const stretched = whole(countdown!, 9000, 31_000);
    expect(unseenSpans(timeline, stretched, APPEARS.countdown)).toEqual([
      { start: 9000, end: 10_000 },
      { start: 12_000, end: 29_000 },
      { start: 34_000, end: 40_000 },
    ]);
  });

  it('is all of a clip over a time the play does not show it', () => {
    const over = whole(skip!, 20_000, 5000);
    expect(unseenSpans(timeline, over, APPEARS.skip)).toEqual([{ start: 20_000, end: 25_000 }]);
  });

  it('is null for an element that is always seen, and for a clip that reads no replay', () => {
    expect(unseenSpans(timeline, skip!, undefined)).toBeNull();
    expect(unseenSpans(timeline, { ...skip!, replay: null }, APPEARS.skip)).toBeNull();
  });

  it('reads the clip’s own range of the replay, not the playfield: a disabled playfield changes nothing', () => {
    const off = structuredClone(timeline);
    off.video
      .find((track) => track.id === 'playfield')!
      .clips.forEach((clip) => {
        if (clip.kind === 'playfield') clip.disabled = true;
      });
    expect(unseenSpans(off, skip!, APPEARS.skip)).toEqual([]);
  });
});

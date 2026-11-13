import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type {
  EditTimeline,
  ElementClip,
  VideoGroup,
  VideoTrack,
} from '../src/edit/edit-timeline.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import {
  layLayoutPresetTracks,
  withCategoryFolders,
  withLayoutPresetTracks,
  withoutLayoutPresetTracks,
} from '../src/edit/preset-tracks-place.ts';
import { reconcileElementClips } from '../src/edit/reconcile.ts';
import { ALWAYS_SEEN } from '../src/edit/appearance.ts';
import { layoutPresetTracksOf, savableTree } from '../src/edit/preset-tracks-save.ts';
import type { TracksSelection } from '../src/edit/preset-tracks-save.ts';
import type {
  LayoutPresetElementClip,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
} from '../src/edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import { drawnLook } from './edit-bake-fixtures.ts';
import type { PlanElements } from './edit-bake-fixtures.ts';
import { addedElement, facts, fullSelection, layoutWithMedia } from './edit-fixtures.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';

const LAYOUT: VideoLayout = layoutWithMedia();
LAYOUT.elements.push(addedElement('custom-note', 'text'));
// Boxes far apart, so that the pivot of a group depends on which of its tracks are there.
const BOXES: Record<string, { x: number; y: number; width: number; height: number }> = {
  'custom-video': { x: 1300, y: 700, width: 320, height: 180 },
  'custom-text': { x: 100, y: 80, width: 320, height: 180 },
  'custom-note': { x: 700, y: 400, width: 200, height: 100 },
};
for (const element of LAYOUT.elements) element.rect = BOXES[element.id] ?? element.rect;

const BOX = { x: 100, y: 100, width: 320, height: 180 };
const CONTEXT: EditContext = {
  facts: facts({}),
  frameMs: 20,
  mediaLengths: new Map(),
  resolvedRects: new Map(LAYOUT.elements.map((element) => [element.id, element.rect ?? BOX])),
};
const PLAN: PlanElements = new Map(
  LAYOUT.elements.map((element) => [element.id, { type: element.type, asset: null }]),
);

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const copy = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(copy);
  return copy;
}

function build(
  tracks: LayoutPresetTracks | null,
  options: { facts?: PlayFacts; rules?: TimelineRules; layout?: VideoLayout } = {},
): EditTimeline {
  return buildEditTimeline({
    rules: options.rules ?? rules(),
    layout: options.layout ?? LAYOUT,
    tracks,
    facts: options.facts ?? CONTEXT.facts,
  });
}

/** A time line of the cards and the play only, as a layout preset is laid on. */
function structure(options: { facts?: PlayFacts; rules?: TimelineRules } = {}): EditTimeline {
  const bare: VideoLayout = {
    ...LAYOUT,
    elements: LAYOUT.elements.filter((element) => element.type === 'playfield'),
  };
  return build(null, { ...options, layout: bare });
}

function edit(timeline: EditTimeline, change: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, LAYOUT, change, CONTEXT);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.timeline;
}

function save(
  timeline: EditTimeline,
  pick: (all: TracksSelection) => TracksSelection = (all) => all,
): LayoutPresetTracks {
  const result = layoutPresetTracksOf({
    timeline,
    layout: LAYOUT,
    selection: pick(fullSelection(savableTree(timeline, LAYOUT))),
    keepKeyframes: true,
    context: CONTEXT,
  });
  if (!result.ok) throw new Error(result.reason);
  return result.tracks;
}

/** Only the tracks `ids` of `all` (and their clips). */
function only(timeline: EditTimeline, ...ids: string[]) {
  return (all: TracksSelection): TracksSelection => {
    const tracks = new Set([...all.tracks].filter((id) => ids.includes(id)));
    const clips = new Set<string>();
    for (const track of [...timeline.video, ...timeline.audio]) {
      if (tracks.has(track.id)) for (const clip of track.clips) clips.add(clip.id);
    }
    return { tracks, clips };
  };
}

const videoTrack = (timeline: EditTimeline, id: string): VideoTrack =>
  timeline.video.find((track) => track.id === id)!;
const clipOf = (timeline: EditTimeline, id: string): ElementClip =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === id) as ElementClip;

describe('a new time line from saved tracks', () => {
  it('is the time line the tracks were saved from, for the same play', () => {
    const original = build(null);
    expect(build(save(original))).toEqual(original);
  });

  it('keeps the layout preset’s groups, links and settings through JSON', () => {
    let original = build(null);
    original = edit(original, {
      op: 'setGroup',
      group: 'overlays',
      patch: { priority: 5, locked: true },
    });
    original = edit(original, { op: 'setTrack', track: 'element-25', patch: { priority: -2 } });
    const saved = JSON.parse(JSON.stringify(save(original))) as LayoutPresetTracks;
    const built = build(saved);
    expect(built).toEqual(original);
    expect(built.links.find((link) => link.id === 'link-element-24-1')).toBeDefined();
  });

  it('stretches a clip over the play to a longer play that fails, and keeps a fixed one in place', () => {
    const original = build(null);
    // A clip 5 s into the play, 3 s long.
    const note = clipOf(original, 'element-25-1');
    note.start = 15_000;
    note.duration = 3000;
    const saved = save(original);
    const longer = facts({ end: 121_000 });
    const built = build(saved, { facts: longer });
    const hud = clipOf(built, 'element-2-1');
    expect([hud.start, hud.duration]).toEqual([10_000, 120_000]);
    expect([clipOf(built, 'element-25-1').start, clipOf(built, 'element-25-1').duration]).toEqual([
      15_000, 3000,
    ]);
    expect(editTimelineProblem(built, { layout: LAYOUT, assets: [] })).toBeNull();
    // The same layout preset on a failed play: the clip over the play ends at the fail, where
    // the replay does, not with the failure effect.
    const failed = build(saved, { facts: facts({ end: 31_000, failTime: 31_000 }) });
    const main = videoTrack(failed, 'playfield');
    const failedHud = clipOf(failed, 'element-2-1');
    const fail = main.clips.find((clip) => clip.kind === 'fail')!;
    expect(failedHud.start + failedHud.duration).toBeCloseTo(fail.start, 6);
  });

  it('gives a shown element with no saved clip its default track', () => {
    const original = build(null);
    // The text `custom-note` is not saved at all.
    const saved = save(original, (all) => all);
    const noNote = structuredClone(saved);
    noNote.video = noNote.video.filter((track) => !('id' in track) || track.id !== 'element-26');
    const built = build(noNote);
    const note = built.video.find((track) =>
      track.clips.some((clip) => clip.kind === 'element' && clip.elementId === 'custom-note'),
    );
    expect(note).toBeDefined();
    // It starts and ends with the play, as a new time line's would.
    const clip = note!.clips[0] as ElementClip;
    expect([clip.start, clip.duration]).toEqual([10_000, 60_000]);
    // With the element out of the layout, nothing is added.
    const layout: VideoLayout = {
      ...LAYOUT,
      elements: LAYOUT.elements.filter((element) => element.id !== 'custom-note'),
    };
    expect(
      build(noNote, { layout }).video.some((track) =>
        track.clips.some((clip) => clip.kind === 'element' && clip.elementId === 'custom-note'),
      ),
    ).toBe(false);
  });
});

describe('what a saved group and link keep', () => {
  const linear = [0, 0, 1, 1] as [number, number, number, number];
  const key = (id: string, at: number, value: number) => ({ id, at, value, curve: linear });

  /** The overlays group scaled up over the 2 s after its first clip starts. */
  function keyedGroup(): EditTimeline {
    const original = build(null);
    const start = clipOf(original, 'element-24-1').start;
    const group = original.groups.find((entry) => entry.id === 'overlays') as VideoGroup;
    group.adjust.scale = { value: 1, keys: [key('s1', start, 1), key('s2', start + 2000, 2)] };
    return original;
  }
  const scaleKeys = (timeline: EditTimeline) =>
    (timeline.groups.find((entry) => entry.id === 'overlays') as VideoGroup).adjust.scale.keys.map(
      (k) => k.at,
    );

  it('move the keys of a group with the start of the play it is laid on', () => {
    const original = keyedGroup();
    expect(scaleKeys(original)).toEqual([10_000, 12_000]);
    const saved = JSON.parse(JSON.stringify(save(original))) as LayoutPresetTracks;
    expect(scaleKeys(build(saved))).toEqual([10_000, 12_000]);
    // Without the player card the play starts 5 s sooner: so do the keys.
    const sooner = rules((r) => (r.intro.playerCard.enabled = false));
    const built = build(saved, { rules: sooner });
    expect(clipOf(built, 'element-24-1').start).toBe(5000);
    expect(scaleKeys(built)).toEqual([5000, 7000]);
  });

  it('are at the first clip of the group when the anchor they are from is not there', () => {
    const saved = JSON.parse(JSON.stringify(save(keyedGroup()))) as LayoutPresetTracks;
    const group = saved.groups.find((entry) => entry.id === 'overlays')!;
    // This play has no results.
    group.keysFrom = { to: 'sceneStart', scene: 'results', offset: 0 };
    const built = build(saved, { rules: rules((r) => (r.outro.results.enabled = false)) });
    const first = Math.min(
      ...built.video
        .filter((track) => track.group === 'overlays')
        .flatMap((track) => track.clips.map((clip) => clip.start)),
    );
    expect(first).toBe(10_000);
    expect(scaleKeys(built)).toEqual([first, first + 2000]);
  });

  it('keep a link, with its fades setting, as the clips of it are placed on their own', () => {
    const original = build(null);
    original.links.find((link) => link.id === 'link-element-24-1')!.fadesLinked = false;
    const saved = JSON.parse(JSON.stringify(save(original))) as LayoutPresetTracks;
    expect(saved.links.map((link) => link.fadesLinked)).toEqual([false]);
    const built = build(saved, { rules: rules((r) => (r.intro.playerCard.enabled = false)) });
    expect(built.links.find((link) => link.id === 'link-element-24-1')!.fadesLinked).toBe(false);
  });

  it('keep a link of several clips whole', () => {
    const original = build(null);
    const link = original.links.find((entry) => entry.id === 'link-element-24-1')!;
    link.clips = [...link.clips, 'element-25-1'].sort();
    const saved = JSON.parse(JSON.stringify(save(original))) as LayoutPresetTracks;
    expect(saved.links.map((entry) => entry.clips)).toEqual([link.clips]);
    const built = build(saved);
    expect(built.links.find((entry) => entry.id === 'link-element-24-1')!.clips).toEqual(
      link.clips,
    );
  });
});

describe('placing clips', () => {
  const gameplayStart = { to: 'gameplayStart', offset: 0 } as const;

  /** The saved tracks of one new track with `clips` over a bare structure. */
  function tracksWith(...clips: Partial<LayoutPresetElementClip>[]): LayoutPresetTracks {
    const track: LayoutPresetVideoTrack = {
      id: 'extra',
      kind: 'video',
      name: 'Extra',
      group: null,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
      transitions: [],
      clips: clips.map((clip, n) => ({
        id: `x${n + 1}`,
        kind: 'element',
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        elementId: 'custom-note',
        replay: null,
        media: { inPoint: 0 },
        transform: structuredClone(clipOf(build(null), 'element-25-1').transform),
        timing: { start: gameplayStart, end: { duration: 1000 } },
        ...clip,
      })),
    };
    return {
      video: [
        { role: 'playfield', id: 'playfield' },
        track,
        { role: 'cards', id: 'cards' },
        { role: 'background', id: 'background' },
      ],
      audio: [
        { role: 'gameplayAudio', id: 'gameplay-audio' },
        { role: 'cardMusic', id: 'card-music' },
      ],
      groups: [],
      links: [],
    };
  }

  const lay = (tracks: LayoutPresetTracks, base = structure()) =>
    layLayoutPresetTracks(base, tracks, LAYOUT);

  it('makes a clip disabled where the card it is anchored to is off', () => {
    const tracks = tracksWith({
      timing: {
        start: { to: 'sceneStart', scene: 'results', offset: 500 },
        end: { to: 'sceneEnd', scene: 'results', offset: 0 },
      },
    });
    const noResults = structure({ rules: rules((r) => (r.outro.results.enabled = false)) });
    const laid = lay(tracks, noResults);
    expect(laid.unplaced).toBe(1);
    const clip = videoTrack(laid.timeline, 'extra').clips[0]!;
    expect(clip.disabled).toBe(true);
    // Next to where the card would be: after the play, which is the last structure there.
    expect(clip.start).toBeGreaterThanOrEqual(70_000);
    // With the card, it is placed and on.
    const placed = lay(tracks);
    expect(placed.unplaced).toBe(0);
    expect(videoTrack(placed.timeline, 'extra').clips[0]!.disabled).toBe(false);
  });

  it('keeps a clip that comes out shorter than 100 ms, as short as allowed and disabled', () => {
    const laid = lay(
      tracksWith({
        timing: { start: gameplayStart, end: { to: 'gameplayStart', offset: 40 } },
      }),
    );
    const clip = videoTrack(laid.timeline, 'extra').clips[0] as ElementClip;
    expect([clip.disabled, clip.duration, laid.unplaced]).toEqual([true, 100, 1]);
  });

  it('moves a clip that runs into another to the first gap after it', () => {
    const laid = lay(
      tracksWith(
        { timing: { start: gameplayStart, end: { duration: 5000 } } },
        { timing: { start: { to: 'gameplayStart', offset: 2000 }, end: { duration: 3000 } } },
      ),
    );
    const clips = videoTrack(laid.timeline, 'extra').clips as ElementClip[];
    expect(clips.map((clip) => [clip.start, clip.duration])).toEqual([
      [10_000, 5000],
      [15_000, 3000],
    ]);
    expect(laid.unplaced).toBe(0);
  });

  it('puts a clip with no gap on a new track beside the first', () => {
    const laid = lay(
      tracksWith(
        { timing: { start: { to: 'videoStart', offset: 0 }, end: { to: 'videoEnd', offset: 0 } } },
        { timing: { start: { to: 'gameplayStart', offset: 1000 }, end: { duration: 2000 } } },
      ),
    );
    const list = laid.timeline.video.map((track) => track.id);
    expect(list).toEqual(['playfield', 'extra', 'extra-2', 'cards', 'background']);
    const second = videoTrack(laid.timeline, 'extra-2');
    expect(second.name).toBe('Extra');
    expect((second.clips[0] as ElementClip).start).toBe(11_000);
  });

  it('lays what a clip reads of the replay from where the playfield is, keeping a saved offset', () => {
    // Level with the playfield 5 s in (beatmap 6 s), 300 ms ahead of it.
    const tracks = tracksWith(
      {
        timing: { start: { to: 'gameplayStart', offset: 5000 }, end: { duration: 2000 } },
        replay: { offset: 300 },
      },
      {
        timing: { start: { to: 'gameplayStart', offset: 10_000 }, end: { duration: 2000 } },
        replay: { offset: 0 },
      },
      {
        timing: {
          start: { to: 'sceneStart', scene: 'results', offset: 0 },
          end: { duration: 2000 },
        },
        replay: null,
      },
    );
    const laid = lay(tracks).timeline;
    const [ahead, level, result] = videoTrack(laid, 'extra').clips as ElementClip[];
    expect(ahead!.replay).toEqual({ inPoint: 6300 });
    expect(level!.replay).toEqual({ inPoint: 11_000 });
    expect(result!.replay).toBeNull();
    // On a play that starts later the same clips read from where its playfield is.
    const other = lay(tracks, structure({ facts: facts({ start: 5000, end: 65_000 }) })).timeline;
    const [shifted] = videoTrack(other, 'extra').clips as ElementClip[];
    expect(shifted!.replay).toEqual({ inPoint: 10_300 });
    expect(editTimelineProblem(laid, { layout: LAYOUT, assets: [] })).toBeNull();
  });

  it('leaves out a clip of an element the layout does not have', () => {
    const tracks = tracksWith({ elementId: 'custom-missing' });
    const laid = lay(tracks);
    expect(laid.dropped).toBe(1);
    expect(videoTrack(laid.timeline, 'extra').clips).toEqual([]);
  });

  it('refuses tracks that do not make a valid time line', () => {
    const tracks = tracksWith({});
    (tracks.video[1] as LayoutPresetVideoTrack).name = 'n'.repeat(100);
    expect(() => lay(tracks)).toThrow(RangeError);
  });

  it('names a new id for an id the time line has', () => {
    const base = structure();
    // `x1`-like ids may be taken: take the layout preset's own track id.
    base.video.push({ ...videoTrack(base, 'playfield'), id: 'extra', clips: [], group: null });
    const tracks = tracksWith({});
    const laid = lay(tracks, base);
    const ids = laid.timeline.video.map((track) => track.id);
    expect(ids).toContain('extra-2');
    expect(videoTrack(laid.timeline, 'extra-2').clips).toHaveLength(1);
  });
});

describe('saved groups keep what the picture showed', () => {
  /** The overlays group scaled, turned and moved, with three tracks in it. */
  function grouped(): EditTimeline {
    let timeline = build(null);
    const group = timeline.groups.find((entry) => entry.id === 'overlays') as VideoGroup;
    group.adjust.scale = { value: 1.5, keys: [] };
    group.adjust.rotation = { value: 20, keys: [] };
    group.adjust.position = { value: [30, -12], keys: [] };
    group.adjust.opacity = { value: 0.8, keys: [] };
    timeline = structuredClone(timeline);
    return timeline;
  }

  const frames = (timeline: EditTimeline, clip: string): number[] => {
    const c = clipOf(timeline, clip);
    const out: number[] = [];
    for (let t = c.start; t < c.start + c.duration; t += 1000) out.push(t);
    return out;
  };

  function expectSame(before: EditTimeline, after: EditTimeline, clip: string): void {
    for (const t of frames(before, clip)) {
      const a = drawnLook(before, clip, t, t, PLAN);
      const b = drawnLook(after, clip, t, t, PLAN);
      expect(b, `${clip} at ${t}`).not.toBeNull();
      expect(a).not.toBeNull();
      expect(Math.hypot(a!.centre[0] - b!.centre[0], a!.centre[1] - b!.centre[1])).toBeLessThan(
        1e-6,
      );
      expect(Math.abs(a!.scale - b!.scale)).toBeLessThan(1e-6);
      expect(Math.abs(a!.rotation - b!.rotation)).toBeLessThan(1e-6);
      expect(Math.abs(a!.opacity - b!.opacity)).toBeLessThan(1e-6);
    }
  }

  // The layout the layout preset is laid with has only the elements it saved a clip of, so that no
  // default track joins the group again.
  const without = (id: string): VideoLayout => ({
    ...LAYOUT,
    elements: LAYOUT.elements.filter((element) => element.id !== id),
  });

  it('shows the single saved track as the group showed it', () => {
    const original = grouped();
    const saved = save(original, only(original, 'element-25'));
    expect(saved.groups.find((group) => group.id === 'overlays')).toBeUndefined();
    const layout = without('custom-video');
    const built = build(saved, { layout });
    expect(built.groups.some((group) => group.id === 'overlays')).toBe(false);
    expectSame(original, built, 'element-25-1');
  });

  it('shows the tracks that stay as the group showed them when another leaves', () => {
    let original = grouped();
    original = edit(original, { op: 'setTrack', track: 'element-26', patch: { name: 'Note' } });
    // The video leaves the group (the tracks left are the two texts).
    const saved = save(original, (all) => {
      const picked = only(original, 'element-25', 'element-26')(all);
      return picked;
    });
    const group = saved.groups.find((entry) => entry.id === 'overlays');
    expect(group).toBeDefined();
    const built = build(saved, { layout: without('custom-video') });
    expectSame(original, built, 'element-25-1');
    expectSame(original, built, 'element-26-1');
  });
});

describe('the folders of the element tracks when a layout preset is switched', () => {
  const NO_TRACKS: LayoutPresetTracks = { video: [], audio: [], groups: [], links: [] };
  const membership = (timeline: EditTimeline): [string, string | null][] =>
    timeline.video.map((track) => [track.id, track.group]);

  it('are made again for the element tracks it adds, as a new time line has them', () => {
    const fresh = build(null);
    expect(fresh.groups.length).toBeGreaterThan(1);
    // The switch takes the element tracks, and the folders they leave empty, away first.
    const without = withoutLayoutPresetTracks(fresh);
    expect(without.groups).toEqual([]);
    const laid = withLayoutPresetTracks(without, NO_TRACKS, LAYOUT, ALWAYS_SEEN).timeline;
    expect(laid.groups).toEqual(fresh.groups);
    expect(membership(laid)).toEqual(membership(fresh));
    expect(editTimelineProblem(laid, { layout: LAYOUT, assets: [] })).toBeNull();
  });

  it('are not made again by an ordinary edit of the layout', () => {
    const fresh = build(null);
    const bare: VideoLayout = {
      ...LAYOUT,
      elements: LAYOUT.elements.filter((element) => element.type === 'playfield'),
    };
    const without = withoutLayoutPresetTracks(fresh);
    // The elements come back one by one by the rules of an ordinary edit: no folder.
    const next = reconcileElementClips(without, LAYOUT, bare, ALWAYS_SEEN);
    expect(next.groups).toEqual([]);
    expect(next.video.some((track) => track.group !== null)).toBe(false);
  });

  it('keep the folder that is there: its tracks are added to it, none is made twice', () => {
    const fresh = build(null);
    const again = withLayoutPresetTracks(
      withoutLayoutPresetTracks(fresh),
      NO_TRACKS,
      LAYOUT,
      ALWAYS_SEEN,
    ).timeline;
    const twice = withLayoutPresetTracks(again, NO_TRACKS, LAYOUT, ALWAYS_SEEN).timeline;
    expect(new Set(twice.groups.map((group) => group.id)).size).toBe(twice.groups.length);
    expect(twice.groups).toEqual(fresh.groups);
  });
});

describe('the folders of element tracks added by a switch that keeps the time line', () => {
  /** A layout of the playfield and the elements `ids` (text and the like). */
  const layoutOf = (...ids: string[]): VideoLayout => ({
    ...LAYOUT,
    elements: [
      ...LAYOUT.elements.filter((element) => element.type === 'playfield'),
      ...LAYOUT.elements.filter((element) => ids.includes(element.id)),
    ],
  });

  it('are made for the tracks a reconcile adds when none of them was there', () => {
    const before = reconcileElementClips(
      build(null, { layout: layoutOf() }),
      layoutOf(),
      layoutOf(),
      ALWAYS_SEEN,
    );
    const layout = layoutOf('custom-video', 'custom-text', 'custom-note');
    const bare = layoutOf();
    const after = withCategoryFolders(
      reconcileElementClips(before, layout, bare, ALWAYS_SEEN),
      before,
      layout,
    );
    expect(after.groups.map((group) => group.id)).toEqual(['overlays']);
    expect(after.video.filter((track) => track.group === 'overlays')).toHaveLength(3);
    expect(editTimelineProblem(after, { layout, assets: [] })).toBeNull();
  });

  it('count a track whose id an element that went had as added all the same', () => {
    // The time line has the text and the picture-less note, then the layout drops both and
    // adds two other elements: the new tracks take the ids the old ones freed.
    const first = layoutOf('custom-text', 'custom-note');
    const before = reconcileElementClips(
      build(null, { layout: layoutOf() }),
      first,
      layoutOf(),
      ALWAYS_SEEN,
    );
    const ids = before.video.map((track) => track.id);
    const next: VideoLayout = {
      ...LAYOUT,
      elements: [
        ...LAYOUT.elements.filter((element) => element.type === 'playfield'),
        addedElement('custom-a', 'text'),
        addedElement('custom-b', 'text'),
      ],
    };
    const reconciled = reconcileElementClips(before, next, first, ALWAYS_SEEN);
    // Their ids are the ones the old tracks had.
    const reused = reconciled.video.filter((track) => ids.includes(track.id));
    expect(reused.some((track) => track.clips[0]?.kind === 'element')).toBe(true);
    const after = withCategoryFolders(reconciled, before, next);
    expect(after.groups.map((group) => group.id)).toEqual(['overlays']);
    expect(after.video.filter((track) => track.group === 'overlays')).toHaveLength(2);
  });

  it('leave a track that was there and a folder that is', () => {
    const layout = layoutOf('custom-video', 'custom-text');
    const there = reconcileElementClips(
      build(null, { layout: layoutOf() }),
      layout,
      layoutOf(),
      ALWAYS_SEEN,
    );
    expect(withCategoryFolders(there, there, layout)).toEqual(there);
  });
});

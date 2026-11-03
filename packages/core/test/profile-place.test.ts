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
import { applyProfileTracks, layProfileTracks } from '../src/edit/profile-place.ts';
import { fullSelection, profileTracksOf, savableTree } from '../src/edit/profile-save.ts';
import type { TracksSelection } from '../src/edit/profile-save.ts';
import type {
  ProfileElementClip,
  ProfileTracks,
  ProfileVideoTrack,
} from '../src/edit/profile-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import { drawnLook } from './edit-bake-fixtures.ts';
import type { PlanElements } from './edit-bake-fixtures.ts';
import { addedElement, facts, layoutWithMedia } from './edit-fixtures.ts';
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
  tracks: ProfileTracks | null,
  options: { facts?: PlayFacts; rules?: TimelineRules; layout?: VideoLayout } = {},
): EditTimeline {
  return buildEditTimeline({
    rules: options.rules ?? rules(),
    layout: options.layout ?? LAYOUT,
    tracks,
    facts: options.facts ?? CONTEXT.facts,
  });
}

/** A time line of the cards and the play only, as a profile is laid on. */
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
): ProfileTracks {
  const result = profileTracksOf({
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

  it('keeps the profile’s groups, links and settings through JSON', () => {
    let original = build(null);
    original = edit(original, {
      op: 'setGroup',
      group: 'overlays',
      patch: { priority: 5, locked: true },
    });
    original = edit(original, { op: 'setTrack', track: 'element-25', patch: { priority: -2 } });
    const saved = JSON.parse(JSON.stringify(save(original))) as ProfileTracks;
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
    // The same profile on a failed play: the clip over the play covers the failure effect too.
    const failed = build(saved, { facts: facts({ end: 31_000, failTime: 31_000 }) });
    const main = videoTrack(failed, 'main');
    const failedHud = clipOf(failed, 'element-2-1');
    const fail = main.clips.find((clip) => clip.kind === 'fail')!;
    expect(failedHud.start + failedHud.duration).toBeCloseTo(fail.start + 1500, 6);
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
    const saved = JSON.parse(JSON.stringify(save(original))) as ProfileTracks;
    expect(scaleKeys(build(saved))).toEqual([10_000, 12_000]);
    // Without the player card the play starts 5 s sooner: so do the keys.
    const sooner = rules((r) => (r.intro.playerCard.enabled = false));
    const built = build(saved, { rules: sooner });
    expect(clipOf(built, 'element-24-1').start).toBe(5000);
    expect(scaleKeys(built)).toEqual([5000, 7000]);
  });

  it('are at the first clip of the group when the anchor they are from is not there', () => {
    const saved = JSON.parse(JSON.stringify(save(keyedGroup()))) as ProfileTracks;
    const group = saved.groups.find((entry) => entry.id === 'overlays')!;
    // This play has no failure card.
    group.keysFrom = { to: 'sceneStart', scene: 'failCard', offset: 0 };
    const built = build(saved);
    const first = Math.min(
      ...built.video
        .filter((track) => track.group === 'overlays')
        .flatMap((track) => track.clips.map((clip) => clip.start)),
    );
    expect(first).toBe(10_000);
    expect(scaleKeys(built)).toEqual([first, first + 2000]);
  });

  it('keep the sync of a link, as the clips of its two sides are placed on their own', () => {
    const original = build(null);
    original.links.find((link) => link.id === 'link-element-24-1')!.sync = 350;
    const saved = JSON.parse(JSON.stringify(save(original))) as ProfileTracks;
    expect(saved.links.map((link) => link.sync)).toEqual([350]);
    const built = build(saved, { rules: rules((r) => (r.intro.playerCard.enabled = false)) });
    expect(built.links.find((link) => link.id === 'link-element-24-1')!.sync).toBe(350);
  });
});

describe('placing clips', () => {
  const gameplayStart = { to: 'gameplayStart', offset: 0 } as const;

  /** The saved tracks of one new track with `clips` over a bare structure. */
  function tracksWith(...clips: Partial<ProfileElementClip>[]): ProfileTracks {
    const track: ProfileVideoTrack = {
      id: 'extra',
      kind: 'video',
      name: 'Extra',
      group: null,
      locked: false,
      hidden: false,
      disabled: false,
      priority: null,
      clips: clips.map((clip, n) => ({
        id: `x${n + 1}`,
        kind: 'element',
        disabled: false,
        name: null,
        elementId: 'custom-note',
        follows: 'main',
        media: { inPoint: 0 },
        transform: structuredClone(clipOf(build(null), 'element-25-1').transform),
        timing: { start: gameplayStart, end: { duration: 1000 } },
        ...clip,
      })),
    };
    return {
      video: [{ role: 'main', id: 'main' }, track],
      audio: [
        { role: 'gameplayAudio', id: 'gameplay-audio' },
        { role: 'cardMusic', id: 'card-music' },
      ],
      groups: [],
      links: [],
    };
  }

  const lay = (tracks: ProfileTracks, base = structure()) => layProfileTracks(base, tracks, LAYOUT);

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
    expect(list).toEqual(['main', 'extra', 'extra-2']);
    const second = videoTrack(laid.timeline, 'extra-2');
    expect(second.name).toBe('Extra');
    expect((second.clips[0] as ElementClip).start).toBe(11_000);
  });

  it('leaves out a clip of an element the layout does not have', () => {
    const tracks = tracksWith({ elementId: 'custom-missing' });
    const laid = lay(tracks);
    expect(laid.dropped).toBe(1);
    expect(videoTrack(laid.timeline, 'extra').clips).toEqual([]);
  });

  it('refuses tracks that do not make a valid time line', () => {
    const tracks = tracksWith({});
    (tracks.video[1] as ProfileVideoTrack).name = 'n'.repeat(100);
    expect(() => lay(tracks)).toThrow(RangeError);
  });

  it('names a new id for an id the time line has, and keeps follows and links right', () => {
    const base = structure();
    // `x1`-like ids may be taken: take the profile's own track id.
    base.video.push({ ...videoTrack(base, 'main'), id: 'extra', clips: [], group: null });
    const tracks = tracksWith({});
    const laid = lay(tracks, base);
    const ids = laid.timeline.video.map((track) => track.id);
    expect(ids).toContain('extra-2');
    const clip = videoTrack(laid.timeline, 'extra-2').clips[0] as ElementClip;
    expect(clip.follows).toBe('main');
  });
});

describe('applying saved tracks to a project', () => {
  it('replaces the element and sound tracks and leaves the structure as it is', () => {
    const original = build(null);
    const saved = save(original);
    // The user cut the project: its card is shorter, a clip of the play on a track of its own.
    let project = build(null);
    project = edit(project, {
      op: 'removeTrack',
      track: 'element-25',
    });
    const main = videoTrack(project, 'main');
    project.video.push({
      ...videoTrack(project, 'main'),
      id: 'pip',
      group: null,
      clips: [structuredClone(main.clips.find((clip) => clip.kind === 'gameplay')!)],
    });
    project.video[project.video.length - 1]!.clips[0]!.id = 'pip-1';
    const beforeMain = JSON.stringify(videoTrack(project, 'main'));
    const beforeAudio = JSON.stringify(project.audio.filter((t) => t.id === 'card-music'));
    const applied = applyProfileTracks(project, saved, LAYOUT);
    expect(JSON.stringify(videoTrack(applied.timeline, 'main'))).toBe(beforeMain);
    expect(JSON.stringify(applied.timeline.audio.filter((t) => t.id === 'card-music'))).toBe(
      beforeAudio,
    );
    // The profile's tracks are there (the removed one back), and the cut stays.
    expect(applied.timeline.video.some((track) => track.id === 'element-25')).toBe(true);
    expect(applied.timeline.video.some((track) => track.id === 'pip')).toBe(true);
    // The links of the play and the cards are kept.
    expect(applied.timeline.links.map((link) => link.id)).toEqual(
      expect.arrayContaining(['link-gameplay-1', 'link-player-card', 'link-element-24-1']),
    );
    expect(editTimelineProblem(applied.timeline, { layout: LAYOUT, assets: [] })).toBeNull();
  });

  it('is the same time line when applied to the project it was saved from', () => {
    const original = build(null);
    expect(applyProfileTracks(original, save(original), LAYOUT).timeline).toEqual(original);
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

  // The layout the profile is laid with has only the elements it saved a clip of, so that no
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

import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import {
  layLayoutPresetTracks,
  withoutLayoutPresetTracks,
} from '../src/edit/preset-tracks-place.ts';
import { ALWAYS_SEEN } from '../../../test-support/always-seen.ts';
import { layoutPresetTracksOf, savableTree } from '../src/edit/preset-tracks-save.ts';
import type { TracksSelection } from '../src/edit/preset-tracks-save.ts';
import type {
  LayoutPresetElementClip,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
} from '../src/edit/preset-tracks.ts';
import { DEFAULT_PRESET_TRACKS } from '../src/layout-preset/builtin-layout-presets.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { audioTrack, facts, fullSelection, media, transform } from './edit-fixtures.ts';
import { BARE_TRACKS, PROJECT_TRACKS, projectOf, rules } from './project-fixtures.ts';

const CONTEXT: EditContext = {
  facts: facts({}),
  frameMs: 20,
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  mediaLengths: new Map(),
  resolvedRects: new Map(),
};

function build(
  tracks: Readonly<LayoutPresetTracks> = PROJECT_TRACKS,
  options: { facts?: PlayFacts; rules?: TimelineRules } = {},
): EditTimeline {
  return projectOf(tracks, { facts: options.facts ?? CONTEXT.facts, rules: options.rules });
}

/** A time line of the cards and the play only, as a layout preset is laid on. */
function structure(options: { facts?: PlayFacts; rules?: TimelineRules } = {}): EditTimeline {
  return build(BARE_TRACKS, options);
}

/** The project with a sound clip of a file linked to its video clip, on a track of its own. */
function withVoice(): EditTimeline {
  const timeline = build();
  const video = clipOf(timeline, 'video-1');
  timeline.audio.push(
    audioTrack('voice', [media('voice-1', video.start, video.duration)], { name: 'Voice' }),
  );
  timeline.links.push({ id: 'link-video-1', clips: ['video-1', 'voice-1'], fadesLinked: true });
  timeline.links.sort((a, b) => (a.id < b.id ? -1 : 1));
  return timeline;
}

function edit(timeline: EditTimeline, change: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, change, CONTEXT);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.timeline;
}

function save(
  timeline: EditTimeline,
  pick: (all: TracksSelection) => TracksSelection = (all) => all,
): LayoutPresetTracks {
  const result = layoutPresetTracksOf({
    timeline,
    selection: pick(fullSelection(savableTree(timeline))),
    keepKeyframes: true,
    context: CONTEXT,
  });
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
    const original = build();
    expect(build(save(original))).toEqual(original);
  });

  it('keeps the layout preset’s groups, links and settings through JSON', () => {
    let original = withVoice();
    original = edit(original, {
      op: 'setGroup',
      group: 'overlays',
      patch: { locked: true },
    });
    original = edit(original, { op: 'setTrack', track: 'note', patch: { locked: true } });
    const saved = JSON.parse(JSON.stringify(save(original))) as LayoutPresetTracks;
    const built = build(saved);
    expect(built).toEqual(original);
    expect(built.links.find((link) => link.id === 'link-video-1')).toBeDefined();
  });

  it('stretches a clip over the play to a longer play that fails, and keeps a fixed one in place', () => {
    const original = build();
    // A clip 5 s into the play, 3 s long.
    const note = clipOf(original, 'note-1');
    note.start = 15_000;
    note.duration = 3000;
    const saved = save(original);
    const longer = facts({ end: 121_000 });
    const built = build(saved, { facts: longer });
    const hud = clipOf(built, 'pp-1');
    expect([hud.start, hud.duration]).toEqual([10_000, 120_000]);
    expect([clipOf(built, 'note-1').start, clipOf(built, 'note-1').duration]).toEqual([
      15_000, 3000,
    ]);
    expect(editTimelineProblem(built, { looks: 'stored', assets: [] })).toBeNull();
    // The same layout preset on a failed play: the clip over the play ends at the fail, where
    // the replay does, not with the failure effect.
    const failed = build(saved, { facts: facts({ end: 31_000, failTime: 31_000 }) });
    const main = videoTrack(failed, 'playfield');
    const failedHud = clipOf(failed, 'pp-1');
    const fail = main.clips.find((clip) => clip.kind === 'fail')!;
    expect(failedHud.start + failedHud.duration).toBeCloseTo(fail.start, 6);
  });

  it('lays a clip of a style this version does not have as it is, to be drawn in the default', () => {
    const tracks = structuredClone(PROJECT_TRACKS) as LayoutPresetTracks;
    const note = tracks.video.find((track) => 'id' in track && track.id === 'note')!;
    if (!('clips' in note)) throw new Error('no clips');
    note.clips[0]!.styleId = 'builtin:text.later';
    const built = build(tracks);
    expect(clipOf(built, 'note-1').styleId).toBe('builtin:text.later');
  });
});

describe('what a saved link keeps', () => {
  it('keep a link, with its fades setting, as the clips of it are placed on their own', () => {
    const original = withVoice();
    original.links.find((link) => link.id === 'link-video-1')!.fadesLinked = false;
    const saved = JSON.parse(JSON.stringify(save(original))) as LayoutPresetTracks;
    expect(saved.links.map((link) => link.fadesLinked)).toEqual([false]);
    const built = build(saved, { rules: rules((r) => (r.intro.playerCard.enabled = false)) });
    expect(built.links.find((link) => link.id === 'link-video-1')!.fadesLinked).toBe(false);
  });

  it('keep a link of several clips whole', () => {
    const original = withVoice();
    const link = original.links.find((entry) => entry.id === 'link-video-1')!;
    link.clips = [...link.clips, 'note-1'].sort();
    const saved = JSON.parse(JSON.stringify(save(original))) as LayoutPresetTracks;
    expect(saved.links.map((entry) => entry.clips)).toEqual([link.clips]);
    const built = build(saved);
    expect(built.links.find((entry) => entry.id === 'link-video-1')!.clips).toEqual(link.clips);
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
      disabled: false,
      transitions: [],
      clips: clips.map((clip, n) => ({
        id: `x${n + 1}`,
        kind: 'element',
        disabled: false,
        name: null,
        fadeInMs: 0,
        fadeOutMs: 0,
        type: 'text',
        styleId: 'builtin:text.plain',
        options: {},
        anchor: 'auto',
        replay: null,
        media: { inPoint: 0, speed: 1 },
        transform: transform({ x: 700, y: 400, width: 200, height: 100 }),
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
    layLayoutPresetTracks(base, tracks, ALWAYS_SEEN);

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
    expect(editTimelineProblem(laid, { looks: 'stored', assets: [] })).toBeNull();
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

describe('saved groups are plain folders', () => {
  it('saves the single saved track of a group as a plain track', () => {
    const original = build();
    const saved = save(original, only(original, 'note'));
    expect(saved.groups.find((group) => group.id === 'overlays')).toBeUndefined();
    const built = build(saved, {});
    expect(built.groups.some((group) => group.id === 'overlays')).toBe(false);
    expect(videoTrack(built, 'note').group).toBeNull();
    expect(clipOf(built, 'note-1')).toEqual(clipOf(original, 'note-1'));
  });

  it('keeps the tracks that stay in the group when another is left out', () => {
    const original = build();
    // The video is left out of the group: the two texts stay in it.
    const saved = save(original, only(original, 'text', 'note'));
    const group = saved.groups.find((entry) => entry.id === 'overlays');
    expect(group).toEqual(original.groups.find((entry) => entry.id === 'overlays'));
    const built = build(saved);
    expect(videoTrack(built, 'text').group).toBe('overlays');
    expect(videoTrack(built, 'note').group).toBe('overlays');
  });

  it('carries no value of its own: a group row`s flags were written to its tracks', () => {
    const original = edit(build(), {
      op: 'setGroup',
      group: 'overlays',
      patch: { disabled: true },
    });
    const saved = save(original);
    expect(saved.groups.find((entry) => entry.id === 'overlays')).toEqual({
      id: 'overlays',
      kind: 'video',
      name: 'Overlays',
      collapsed: expect.any(Boolean),
    });
    expect(
      saved.video
        .filter((entry) => 'group' in entry && entry.group === 'overlays')
        .map((t) => (t as LayoutPresetVideoTrack).disabled),
    ).toEqual([true, true, true]);
  });
});

describe('the folders of the element tracks when a layout preset is switched', () => {
  const membership = (timeline: EditTimeline): [string, string | null][] =>
    timeline.video.map((track) => [track.id, track.group]);

  it('are made again for the element tracks it adds, as a new time line has them', () => {
    const fresh = build(DEFAULT_PRESET_TRACKS);
    expect(fresh.groups.length).toBeGreaterThan(1);
    // The switch takes the element tracks, and the folders they leave empty, away first.
    const without = withoutLayoutPresetTracks(fresh);
    expect(without.groups).toEqual([]);
    const laid = layLayoutPresetTracks(without, DEFAULT_PRESET_TRACKS, ALWAYS_SEEN).timeline;
    expect(laid.groups).toEqual(fresh.groups);
    expect(membership(laid)).toEqual(membership(fresh));
    expect(editTimelineProblem(laid, { looks: 'stored', assets: [] })).toBeNull();
  });

  it('leaves the cut of the play and the structure alone', () => {
    const fresh = build(DEFAULT_PRESET_TRACKS);
    const without = withoutLayoutPresetTracks(fresh);
    expect(without.video.map((track) => track.id)).toEqual(['background', 'playfield', 'cards']);
    expect(without.audio.map((track) => track.id)).toEqual(['gameplay-audio', 'card-music']);
  });
});

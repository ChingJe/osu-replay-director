// Applying a layout preset's tracks to a time line that is already cut: the user's clip times stay,
// the look is the layout preset's (`applyLayoutPresetTracks`).
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { Animated, EditTimeline, ElementClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { withPlaySide } from '../src/edit/play-side.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import type {
  LayoutPresetElementClip,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
} from '../src/edit/preset-tracks.ts';
import { builtinTracks } from '../src/layout-presets/builtin-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { audioTrack, CLIP_FILE, element, facts, media } from './edit-fixtures.ts';
import { BARE_TRACKS, PROJECT_TRACKS, projectOf } from './project-fixtures.ts';

const FRAME_MS = 20;
const APPEARS = {};

const apply = (timeline: EditTimeline, tracks: Readonly<LayoutPresetTracks>) =>
  applyLayoutPresetTracks(timeline, tracks, { appears: APPEARS });

const video = (timeline: EditTimeline, id: string): VideoTrack =>
  timeline.video.find((track) => track.id === id)!;
const clipsOf = (timeline: EditTimeline, id: string): ElementClip[] =>
  video(timeline, id).clips as ElementClip[];
const saved = (tracks: LayoutPresetTracks, id: string): LayoutPresetVideoTrack =>
  tracks.video.find((entry) => 'clips' in entry && entry.id === id) as LayoutPresetVideoTrack;

const rect = (x: number) => ({ x, y: 10, width: 100, height: 50 });
const key = (id: string, at: number, value: number) => ({
  id,
  at,
  value,
  curve: [0, 0, 1, 1] as [number, number, number, number],
});

/** The ids of the tracks, bottom to top. */
const order = (timeline: EditTimeline): string[] => timeline.video.map((track) => track.id);

/** A preset of the tracks `entries` makes and a copy of `change` made to it. */
function presetWith(
  base: Readonly<LayoutPresetTracks>,
  change: (tracks: LayoutPresetTracks) => void,
): LayoutPresetTracks {
  const copy = structuredClone(base) as LayoutPresetTracks;
  change(copy);
  return copy;
}

describe('applying tracks to a time line that was cut', () => {
  const original = projectOf(PROJECT_TRACKS);
  const start = timelineStructure(original).gameplay!.start;

  /** `original` with the pp clip cut into two at 10 s into the play. */
  function cut(): EditTimeline {
    const timeline = structuredClone(original);
    const track = video(timeline, 'pp');
    const first = track.clips[0] as ElementClip;
    const second = structuredClone(first);
    second.id = 'pp-2';
    first.duration = 10_000;
    second.start = first.start + 10_000;
    second.duration = 20_000;
    second.replay = { inPoint: first.replay!.inPoint + 10_000 };
    track.clips.push(second);
    return timeline;
  }

  const restyled = presetWith(PROJECT_TRACKS, (tracks) => {
    const clip = saved(tracks, 'pp').clips[0]!;
    clip.styleId = 'builtin:pp.arc';
    clip.options = { ...clip.options, showFc: false };
    clip.anchor = 'left';
    clip.transform.rect = rect(7);
    clip.transform.opacity = { value: 0.5, keys: [] };
  });

  it('keeps the times, the cuts and the ids of a track both have, and changes the look', () => {
    const timeline = cut();
    const result = apply(timeline, restyled);
    const now = clipsOf(result.timeline, 'pp');
    expect(now.map((clip) => [clip.id, clip.start, clip.duration, clip.replay])).toEqual(
      clipsOf(timeline, 'pp').map((clip) => [clip.id, clip.start, clip.duration, clip.replay]),
    );
    for (const clip of now) {
      expect(clip.styleId).toBe('builtin:pp.arc');
      expect(clip.options).toMatchObject({ showFc: false });
      expect(clip.anchor).toBe('left');
      expect(clip.transform.rect).toEqual(rect(7));
      expect(clip.transform.opacity).toEqual({ value: 0.5, keys: [] });
    }
    // The look of a clip is its own: the saved clip is not shared with the two.
    expect(now[0]!.options).not.toBe(now[1]!.options);
    expect(editTimelineProblem(result.timeline, { looks: 'stored', assets: [] })).toBeNull();
    expect([result.added, result.removed, result.keptKeyframes]).toEqual([0, 0, 0]);
  });

  it('does not touch what the layout preset says nothing of: name, fades, disabled, lock', () => {
    const timeline = cut();
    const first = clipsOf(timeline, 'pp')[0]!;
    first.name = 'Mine';
    first.fadeInMs = 300;
    first.disabled = true;
    video(timeline, 'pp').locked = true;
    const result = apply(timeline, restyled);
    const now = clipsOf(result.timeline, 'pp')[0]!;
    expect([now.name, now.fadeInMs, now.disabled]).toEqual(['Mine', 300, true]);
    expect(video(result.timeline, 'pp').locked).toBe(true);
  });

  it('takes the track’s name and eye from the layout preset', () => {
    const preset = presetWith(PROJECT_TRACKS, (tracks) => {
      saved(tracks, 'pp').name = 'Performance';
      saved(tracks, 'pp').disabled = true;
    });
    const track = video(apply(cut(), preset).timeline, 'pp');
    expect([track.name, track.disabled]).toEqual(['Performance', true]);
  });

  it('leaves a clip with no counterpart of its type, and adds none the layout preset has', () => {
    const timeline = cut();
    // A text the user put on the pp track: the layout preset has no text on that track.
    clipsOf(timeline, 'pp').push(element('mine', 'text', start + 40_000, 2000));
    const preset = presetWith(PROJECT_TRACKS, (tracks) => {
      const track = saved(tracks, 'pp');
      const extra = structuredClone(track.clips[0]!) as LayoutPresetElementClip;
      extra.id = 'pp-extra';
      extra.timing = { start: { to: 'gameplayStart', offset: 30_000 }, end: { duration: 1000 } };
      track.clips.push(extra);
      track.clips[0]!.styleId = 'builtin:pp.arc';
    });
    const now = clipsOf(apply(timeline, preset).timeline, 'pp');
    expect(now.map((clip) => clip.id)).toEqual(['pp-1', 'pp-2', 'mine']);
    const mine = now.find((clip) => clip.id === 'mine')!;
    expect(mine.styleId).toBe(element('x', 'text', 0, 1).styleId);
    expect(now.find((clip) => clip.id === 'pp-1')!.styleId).toBe('builtin:pp.arc');
  });
});

describe('which saved clip a clip takes its look from', () => {
  /** A pp track of three saved clips, each with its own box: x = 1, 2, 3 (see `ranges`). */
  const original = projectOf(PROJECT_TRACKS);
  const gameplayStart = timelineStructure(original).gameplay!.start;
  const ranges = [
    [0, 4000],
    [6000, 30_000],
    [40_000, 50_000],
  ] as const;
  const preset = presetWith(PROJECT_TRACKS, (tracks) => {
    const track = saved(tracks, 'pp');
    const proto = track.clips[0]!;
    track.clips = ranges.map(([from, to], n) => {
      const clip = structuredClone(proto) as LayoutPresetElementClip;
      clip.id = `pp-${n + 1}`;
      clip.timing = {
        start: { to: 'gameplayStart', offset: from },
        end: { duration: to - from },
      };
      clip.transform.rect = rect(n + 1);
      return clip;
    });
  });

  /** The box x a project clip from `from` for `length` ms takes (relative to the play's start). */
  function boxOf(from: number, length: number, type: 'pp' | 'text' = 'pp'): number | null {
    const timeline = structuredClone(original);
    const track = video(timeline, 'pp');
    const proto = track.clips[0] as ElementClip;
    const probe = structuredClone(proto);
    probe.id = 'probe';
    probe.start = gameplayStart + from;
    probe.duration = length;
    probe.replay = { inPoint: Math.max(1000, proto.replay!.inPoint + from) };
    if (type === 'text') {
      const text = element('probe', 'text', 0, 1);
      probe.type = text.type;
      probe.styleId = text.styleId;
      probe.options = text.options;
      probe.replay = null;
    }
    track.clips = [probe];
    const result = apply(timeline, preset);
    return clipsOf(result.timeline, 'pp')[0]!.transform.rect?.x ?? null;
  }

  it('is the one whose range contains the start of the clip', () => {
    expect(boxOf(7000, 500)).toBe(2);
    // Even when another overlaps it for longer.
    expect(boxOf(3000, 40_000)).toBe(1);
    expect(boxOf(45_000, 500)).toBe(3);
  });

  it('is otherwise the one the clip overlaps longest', () => {
    // From before the play to 20 s in: 4 s over the first, 14 s over the second.
    expect(gameplayStart).toBeGreaterThan(3000);
    expect(boxOf(-3000, 23_000)).toBe(2);
    // The other way round: 3.9 s over the first, 0.2 s over the second.
    expect(boxOf(-3000, 6900)).toBe(1);
  });

  it('is otherwise the earliest', () => {
    // In the gap between the second and the third, overlapping none.
    expect(boxOf(32_000, 3000)).toBe(1);
  });

  it('is only one of the type of the clip', () => {
    // A text clip on the track has no pp counterpart: it keeps its own box.
    const own = (clipsOf(original, 'pp')[0] as ElementClip).transform.rect!.x;
    expect(boxOf(7000, 500, 'text')).toBe(own);
    expect([1, 2, 3]).not.toContain(own);
  });
});

describe('the animated properties of the clips', () => {
  const original = projectOf(PROJECT_TRACKS);
  const preset = presetWith(PROJECT_TRACKS, (tracks) => {
    const transform = saved(tracks, 'pp').clips[0]!.transform;
    transform.opacity = { value: 1, keys: [key('a', 0, 0), key('b', 1000, 1)] };
    transform.position = { value: [5, 6], keys: [] };
    transform.scale = { value: 2, keys: [] };
  });

  it('are taken whole when the user did not key them: the value and the keys', () => {
    const result = apply(structuredClone(original), preset);
    const transform = clipsOf(result.timeline, 'pp')[0]!.transform;
    expect(transform.opacity.keys.map((k) => [k.at, k.value])).toEqual([
      [0, 0],
      [1000, 1],
    ]);
    expect(transform.position.value).toEqual([5, 6]);
    expect(transform.scale.value).toBe(2);
    expect(result.keptKeyframes).toBe(0);
  });

  it('stay the user’s when the user keyed them, the others taken', () => {
    const timeline = structuredClone(original);
    const mine: Animated<number> = { value: 0.3, keys: [key('u', 500, 0.3), key('v', 900, 0.9)] };
    clipsOf(timeline, 'pp')[0]!.transform.opacity = mine;
    const result = apply(timeline, preset);
    const transform = clipsOf(result.timeline, 'pp')[0]!.transform;
    expect(transform.opacity).toEqual(mine);
    expect(transform.scale.value).toBe(2);
    expect(result.keptKeyframes).toBe(1);
  });

  it('are not counted as kept when they match the layout preset’s but for the key ids', () => {
    const timeline = structuredClone(original);
    clipsOf(timeline, 'pp')[0]!.transform.opacity = {
      value: 1,
      keys: [key('x1', 0, 0), key('x2', 1000, 1)],
    };
    expect(apply(timeline, preset).keptKeyframes).toBe(0);
  });

  it('are not counted as kept when they are what the layout preset has', () => {
    const timeline = structuredClone(original);
    clipsOf(timeline, 'pp')[0]!.transform.opacity = structuredClone(
      saved(preset, 'pp').clips[0]!.transform.opacity,
    );
    expect(apply(timeline, preset).keptKeyframes).toBe(0);
  });

  it('count each clip that kept some, not each property', () => {
    const timeline = structuredClone(original);
    const clip = clipsOf(timeline, 'pp')[0]!;
    clip.transform.opacity = { value: 0.2, keys: [key('u', 5, 0.2)] };
    clip.transform.scale = { value: 3, keys: [key('w', 5, 3)] };
    expect(apply(timeline, preset).keptKeyframes).toBe(1);
  });
});

describe('the tracks added and the tracks removed', () => {
  /** The default look with the user's `video`, `text` and `note` overlays, and a sound clip. */
  function project(): EditTimeline {
    const timeline = projectOf(PROJECT_TRACKS);
    const clip = elementClipsOf(timeline).find((c) => c.id === 'video-1')!;
    timeline.audio.push(audioTrack('voice', [media('voice-1', clip.start, clip.duration)]));
    timeline.links.push({ id: 'link-video-1', clips: ['video-1', 'voice-1'], fadesLinked: true });
    return timeline;
  }
  const small = builtinTracks(
    [
      {
        id: 'pp',
        type: 'pp',
        style: 'classic',
        rect: rect(9),
      },
      { id: 'combo-new', type: 'combo', style: 'classic', rect: rect(8) },
    ],
    CLASSIC_THEME,
  );

  it('removes the tracks of HUD and info elements the layout preset lacks, and their links', () => {
    const timeline = project();
    const hud = elementClipsOf(timeline).find((c) => c.id === 'skin-score-1')!;
    timeline.links.push({ id: 'link-hud', clips: [hud.id, 'voice-1'], fadesLinked: false });
    timeline.links.sort((a, b) => (a.id < b.id ? -1 : 1));
    const result = apply(timeline, small);
    const kept = ['background', 'playfield', 'cards', 'video', 'text', 'note', 'pp', 'combo-new'];
    expect(order(result.timeline).sort()).toEqual([...kept].sort());
    const was = order(timeline).filter((id) => !kept.includes(id));
    expect(was.length).toBeGreaterThan(5);
    expect(result.removed).toBe(was.length);
    expect(result.timeline.links.map((link) => link.id)).not.toContain('link-hud');
    expect(result.timeline.links.map((link) => link.id)).toContain('link-video-1');
    expect(
      editTimelineProblem(result.timeline, { looks: 'stored', assets: [CLIP_FILE] }),
    ).toBeNull();
    // The folders the removed tracks were in go with them.
    expect(
      result.timeline.groups.every((group) =>
        result.timeline.video.some((track) => track.group === group.id),
      ),
    ).toBe(true);
  });

  it('keeps a track with any text, picture, video or other clip, HUD clips on it with it', () => {
    const timeline = project();
    // A track of the HUD with the user's text on it too.
    clipsOf(timeline, 'skin-score')[0]!.duration = 5000;
    clipsOf(timeline, 'skin-score').push(
      element('mine', 'text', clipsOf(timeline, 'skin-score')[0]!.start + 10_000, 1000),
    );
    const result = apply(timeline, small);
    expect(order(result.timeline)).toContain('skin-score');
    expect(clipsOf(result.timeline, 'skin-score').map((clip) => clip.id)).toEqual([
      'skin-score-1',
      'mine',
    ]);
    for (const id of ['video', 'text', 'note']) expect(order(result.timeline)).toContain(id);
    expect(result.removed).toBeGreaterThan(0);
  });

  it('keeps the structure tracks and the project’s own sound tracks', () => {
    const result = apply(project(), small);
    for (const id of ['background', 'playfield', 'cards'])
      expect(order(result.timeline)).toContain(id);
    expect(result.timeline.audio.map((track) => track.id)).toEqual([
      'gameplay-audio',
      'card-music',
      'voice',
    ]);
    expect(result.timeline.links.map((link) => link.id)).toContain('link-video-1');
  });

  it('adds the tracks only the layout preset has, placed as in a new project', () => {
    const timeline = project();
    const result = apply(timeline, small);
    expect(result.added).toBe(1);
    const track = video(result.timeline, 'combo-new');
    expect(track.clips).toHaveLength(1);
    const where = timelineStructure(result.timeline).gameplay!;
    expect([track.clips[0]!.start, (track.clips[0] as ElementClip).duration]).toEqual([
      where.start,
      where.playEnd - where.start,
    ]);
  });

  it('adds a sound track the layout preset has and the project lacks, but not one it has', () => {
    const timeline = project();
    const preset = presetWith(small, (tracks) => {
      tracks.audio.push(
        {
          id: 'voice',
          kind: 'audio',
          name: 'Other name',
          group: null,
          locked: false,
          muted: false,
          volumeDb: -3,
          clips: [],
        },
        {
          id: 'bgm',
          kind: 'audio',
          name: 'Bgm',
          group: null,
          locked: false,
          muted: false,
          volumeDb: 0,
          clips: [],
        },
      );
    });
    const result = apply(timeline, preset);
    expect(result.timeline.audio.map((track) => track.id)).toEqual([
      'gameplay-audio',
      'card-music',
      'voice',
      'bgm',
    ]);
    expect(result.timeline.audio.find((track) => track.id === 'voice')).toEqual(
      timeline.audio.find((track) => track.id === 'voice'),
    );
    expect(result.added).toBe(2);
  });
});

describe('the order of the tracks', () => {
  const preset = presetWith(BARE_TRACKS, (tracks) => {
    const hud = builtinTracks(
      [
        { id: 'pp', type: 'pp', style: 'classic', rect: rect(1) },
        { id: 'combo-new', type: 'combo', style: 'classic', rect: rect(2) },
        { id: 'note', type: 'text', style: 'plain', rect: rect(3) },
      ],
      CLASSIC_THEME,
    );
    tracks.video = hud.video;
    tracks.groups = hud.groups;
  });

  /** The test project with the user's own track `mine` over the track `below`. */
  function withMine(below: string): EditTimeline {
    const timeline = projectOf(PROJECT_TRACKS);
    const mine: VideoTrack = {
      ...structuredClone(video(timeline, 'note')),
      id: 'mine',
      group: null,
      clips: [element('mine-1', 'text', 5000, 1000)],
    };
    timeline.video.splice(timeline.video.findIndex((track) => track.id === below) + 1, 0, mine);
    return timeline;
  }

  it('is the layout preset’s, the project’s own tracks staying over the one that was below them', () => {
    const result = apply(withMine('playfield'), preset);
    expect(order(result.timeline)).toEqual([
      'background',
      'playfield',
      'mine',
      'pp',
      'combo-new',
      'cards',
      'video',
      'text',
      'note',
    ]);
    expect(
      editTimelineProblem(result.timeline, { looks: 'stored', assets: [CLIP_FILE] }),
    ).toBeNull();
  });

  it('keeps a folder together when a track of the project is over one of its tracks', () => {
    // The user's track is over the first track of the skin's folder, which the layout preset keeps.
    const timeline = projectOf(PROJECT_TRACKS);
    const first = timeline.video.find((track) => track.id === 'skin-score')!;
    const second = timeline.video.find((track) => track.id === 'skin-accuracy')!;
    expect(first.group).toBe(second.group);
    const result = apply(withMineAfter(timeline, 'skin-score'), DEFAULT_PRESET_TRACKS);
    const ids = order(result.timeline);
    expect(ids.indexOf('skin-accuracy')).toBe(ids.indexOf('skin-score') + 1);
    const folder = ids.filter(
      (id) => result.timeline.video.find((track) => track.id === id)!.group === first.group,
    );
    expect(folder.length).toBeGreaterThan(2);
    expect(ids.indexOf('mine')).toBe(ids.indexOf(folder[folder.length - 1]!) + 1);
    expect(
      editTimelineProblem(result.timeline, { looks: 'stored', assets: [CLIP_FILE] }),
    ).toBeNull();
  });
});

/** `timeline` with the user's track `mine` right over the track `below`, whatever folder that is in. */
function withMineAfter(timeline: EditTimeline, below: string): EditTimeline {
  const result = structuredClone(timeline);
  const mine: VideoTrack = {
    ...structuredClone(video(result, 'note')),
    id: 'mine',
    group: null,
    clips: [element('mine-1', 'text', 5000, 1000)],
  };
  result.video.splice(result.video.findIndex((track) => track.id === below) + 1, 0, mine);
  return result;
}

describe('the playfield', () => {
  const timeline = projectOf(PROJECT_TRACKS);
  const preset = presetWith(PROJECT_TRACKS, (tracks) => {
    const place = tracks.video.find((entry) => 'role' in entry && entry.role === 'playfield')!;
    if (!('transform' in place) || place.transform === undefined) throw new Error('no transform');
    place.transform.rect = rect(40);
    place.transform.scale = { value: 0.8, keys: [] };
    place.transform.opacity = { value: 1, keys: [key('p', 0, 0.5), key('q', 500, 1)] };
  });

  it('takes the box and the animated properties of the saved playfield', () => {
    const result = apply(timeline, preset);
    const play = video(result.timeline, 'playfield').clips.filter((c) => c.kind === 'playfield');
    expect(play.length).toBeGreaterThan(0);
    for (const clip of play) {
      expect(clip.transform.rect).toEqual(rect(40));
      expect(clip.transform.scale.value).toBe(0.8);
      expect(clip.transform.opacity.keys).toHaveLength(2);
    }
  });

  it('gives a cut of the play on a track of its own the same look', () => {
    const mine = structuredClone(timeline);
    const main = video(mine, 'playfield');
    const play = main.clips.find((c) => c.kind === 'playfield')!;
    mine.video.push({
      ...structuredClone(main),
      id: 'pip',
      group: null,
      clips: [{ ...structuredClone(play), id: 'pip-1' }],
    });
    const result = apply(mine, preset);
    const pip = video(result.timeline, 'pip').clips[0]!;
    expect(pip.transform.rect).toEqual(rect(40));
    expect(pip.transform.scale.value).toBe(0.8);
  });

  it('keeps the properties the user keyed', () => {
    const mine = structuredClone(timeline);
    const first = video(mine, 'playfield').clips.find((c) => c.kind === 'playfield')!;
    first.transform.scale = { value: 1, keys: [key('s', 100, 1), key('t', 900, 1.5)] };
    const result = apply(mine, preset);
    const now = video(result.timeline, 'playfield').clips.find((c) => c.kind === 'playfield')!;
    expect(now.transform.scale.keys).toHaveLength(2);
    expect(now.transform.rect).toEqual(rect(40));
    expect(result.keptKeyframes).toBe(1);
  });
});

describe('applying the tracks a project was made from', () => {
  const plays = [facts({}), facts({ end: 41_000, failTime: 41_000 })];
  const all: [string, Readonly<LayoutPresetTracks>][] = [
    ['default look', DEFAULT_PRESET_TRACKS],
    ['test project', PROJECT_TRACKS],
    ...BUILTIN_LAYOUT_PRESETS.map((preset): [string, Readonly<LayoutPresetTracks>] => [
      preset.id,
      preset.parts.tracks,
    ]),
  ];

  it('changes nothing (Revert on a project just made)', () => {
    for (const [name, tracks] of all) {
      for (const play of plays) {
        const timeline = projectOf(tracks, { facts: play });
        const result = apply(timeline, tracks);
        expect(result.timeline, name).toEqual(timeline);
        expect([result.added, result.removed, result.keptKeyframes], name).toEqual([0, 0, 0]);
      }
    }
  });

  it('changes nothing for the tracks saved back from it', () => {
    for (const [name, tracks] of all) {
      const timeline = projectOf(tracks);
      const again = layoutPresetTracksOf(timeline, FRAME_MS);
      expect(apply(timeline, again).timeline, name).toEqual(timeline);
    }
  });

  it('is the time line another layout preset makes, when the project was not cut', () => {
    // (The test project's own tracks are the user's: they stay, see below.)
    const presets = all.filter(([name]) => name !== 'test project');
    for (const [from, a] of presets) {
      for (const [to, b] of presets) {
        // The play's fades are the rules' to write, as applying a layout preset does after its tracks.
        const result = withPlaySide(
          apply(projectOf(a), b).timeline,
          DEFAULT_TIMELINE_RULES.transitions,
        );
        const wanted = projectOf(b);
        expect(
          result.video.map((track) => track.id),
          `${from} → ${to}`,
        ).toEqual(wanted.video.map((track) => track.id));
        expect(result, `${from} → ${to}`).toEqual(wanted);
      }
    }
  });
});

describe('the user’s own tracks when another layout preset is applied', () => {
  it('stay with their clips when the layout preset replaces the HUD', () => {
    const timeline = projectOf(PROJECT_TRACKS);
    const result = apply(timeline, BUILTIN_LAYOUT_PRESETS[1]!.parts.tracks).timeline;
    for (const id of ['video', 'text', 'note']) {
      expect(video(result, id)).toEqual(video(timeline, id));
    }
    expect(editTimelineProblem(result, { looks: 'stored', assets: [CLIP_FILE] })).toBeNull();
  });
});

describe('the project’s own folders', () => {
  it('stay, with their folded state, when their tracks stay', () => {
    const timeline = projectOf(PROJECT_TRACKS);
    timeline.groups.find((g) => g.id === 'overlays')!.collapsed = true;
    const result = apply(timeline, BUILTIN_LAYOUT_PRESETS[1]!.parts.tracks).timeline;
    expect(result.groups.find((g) => g.id === 'overlays')).toEqual(
      timeline.groups.find((g) => g.id === 'overlays'),
    );
  });

  it('go when applying leaves them with no track', () => {
    const timeline = projectOf(PROJECT_TRACKS);
    const result = apply(timeline, BUILTIN_LAYOUT_PRESETS[1]!.parts.tracks).timeline;
    const used = new Set(result.video.map((track) => track.group));
    expect(result.groups.every((group) => used.has(group.id))).toBe(true);
    expect(result.groups.some((g) => g.id === 'skin-hud')).toBe(false);
  });
});

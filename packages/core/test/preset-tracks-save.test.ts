import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PLAYFIELD_SEED, playfieldClipsOf } from '../src/edit/playfield-look.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { timelineAssets } from '../src/edit/media-assets.ts';
import { checkLayoutPresetTracks } from '../src/layout-presets/check-layout-preset-tracks.ts';
import { firstProblem } from '../src/field-checks.ts';
import { restingTransform } from '../src/edit/element-tracks.ts';
import { playfieldPlaceOf } from '../src/edit/preset-tracks.ts';
import { audioTrack, CLIP_FILE, facts, media, videoTrack } from './edit-fixtures.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';

const CONTEXT: EditContext = {
  facts: onePlay(facts({})),
  frameMs: 20,
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  fallbackTheme: CLASSIC_THEME,
  fallbackSkin: DEFAULT_PLAYFIELD_SEED,
  mediaLengths: new Map(),
  resolvedRects: new Map(),
};

/**
 * The time line of a new project on the test tracks (HUD, widgets and overlays in folders), with
 * the sound of the video: a clip on a track `voice`, linked to the video clip.
 */
function base(): EditTimeline {
  const timeline = projectOf(PROJECT_TRACKS, { facts: CONTEXT.facts.first });
  const video = timeline.video.flatMap((track) => track.clips).find((c) => c.id === 'video-1')!;
  timeline.audio.push(
    audioTrack('voice', [media('voice-1', video.start, (video as ElementClip).duration)]),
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

/** The tracks part of a layout preset saved from `timeline`: the whole time line. */
function save(timeline: EditTimeline) {
  return layoutPresetTracksOf(timeline, CONTEXT.frameMs);
}

const elementClip = (timeline: EditTimeline, id: string): ElementClip =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === id) as ElementClip;

describe('what is left out of a layout preset', () => {
  it('is a track that holds a clip of the play, which is the user’s cut', () => {
    const cut = base();
    const main = cut.video.find((track) => track.id === 'playfield')!;
    cut.video.push({
      ...main,
      id: 'pip',
      group: null,
      clips: [main.clips.find((clip) => clip.kind === 'playfield')!],
    });
    const ids = save(cut).video.map((track) => ('role' in track ? track.role : track.id));
    expect(ids).not.toContain('pip');
  });

  it('is a link to a clip that is not saved, such as one of the cut of the play', () => {
    const cut = base();
    const main = cut.video.find((track) => track.id === 'playfield')!;
    const play = main.clips.find((clip) => clip.kind === 'playfield')!;
    cut.video.push({ ...main, id: 'pip', group: null, clips: [{ ...play, id: 'pip-1' }] });
    cut.links.push({ id: 'link-pip', clips: ['note-1', 'pip-1'], fadesLinked: false });
    cut.links.sort((a, b) => (a.id < b.id ? -1 : 1));
    expect(save(cut).links.map((link) => link.id)).toEqual(['link-video-1']);
  });
});

describe('layoutPresetTracksOf', () => {
  it('saves every track with the structure as places, and passes the layout preset check', () => {
    const timeline = base();
    const tracks = save(timeline);
    const assets = timelineAssets(tracks);
    expect(assets).toEqual([CLIP_FILE]);
    expect(tracks.video.map((track) => ('role' in track ? track.role : track.id))).toEqual(
      timeline.video.map((track) => track.id),
    );
    expect(tracks.audio.map((track) => ('role' in track ? track.role : track.id))).toEqual([
      'gameplayAudio',
      'cardMusic',
      'voice',
    ]);
    // Only the link between two saved clips; the play's and the cards' links are the rules'.
    expect(tracks.links.map((link) => link.id)).toEqual(['link-video-1']);
    expect(tracks.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets', 'overlays']);
    expect(
      firstProblem(() => checkLayoutPresetTracks(tracks, 'tracks', { looks: 'stored', assets })),
    ).toBe(null);
  });

  it('anchors a clip over the whole play to both ends of the play', () => {
    const tracks = save(base());
    const track = tracks.video.find((entry) => 'id' in entry && entry.id === 'note');
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    // A passed play: its end is both the play's and the gameplay's; the clip is saved as the
    // built-in presets make theirs, from the start of the play to where it ends.
    expect(clip?.timing).toMatchObject({ start: { to: 'gameplayStart', offset: 0 } });
    expect(clip?.timing.end).toMatchObject({ offset: 0 });
  });

  it('saves a group even when one track of it is left, and the group as the folder it is', () => {
    const timeline = base();
    for (const id of ['text', 'note']) {
      timeline.video = timeline.video.filter((track) => track.id !== id);
    }
    const tracks = save(timeline);
    expect(tracks.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets', 'overlays']);
    const track = tracks.video.find((entry) => 'id' in entry && entry.id === 'video');
    expect(track !== undefined && 'group' in track ? track.group : 'missing').toBe('overlays');
  });

  it('does not save a group none of whose tracks is there', () => {
    const timeline = base();
    timeline.video = timeline.video.filter(
      (track) => !['video', 'text', 'note'].includes(track.id),
    );
    expect(save(timeline).groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets']);
  });

  it('saves a group as a folder with no values', () => {
    const timeline = base();
    const group = save(timeline).groups.find((entry) => entry.id === 'widgets');
    expect(group).toEqual(timeline.groups.find((entry) => entry.id === 'widgets'));
  });

  it('saves a track whose eye is off as off, and a link only when both its clips are saved', () => {
    let timeline = base();
    timeline = edit(timeline, { op: 'setTrack', track: 'video', patch: { disabled: true } });
    const tracks = save(timeline);
    const video = tracks.video.find((entry) => 'id' in entry && entry.id === 'video');
    expect(video).toMatchObject({ disabled: true });
    expect(video !== undefined && 'clips' in video ? video.clips.map((c) => c.id) : []).toEqual([
      'video-1',
    ]);
    // The track is saved off with its clip, so the link to the sound is kept.
    expect(tracks.links.map((link) => link.id)).toEqual(['link-video-1']);
    expect(
      tracks.audio.flatMap((track) => ('clips' in track ? track.clips.map((c) => c.id) : [])),
    ).toEqual(['voice-1']);
  });

  it('keeps the flags of the tracks, whether a group row set them or not', () => {
    let timeline = base();
    timeline = edit(timeline, { op: 'setGroup', group: 'overlays', patch: { disabled: true } });
    timeline = edit(timeline, {
      op: 'setTrack',
      track: 'note',
      patch: { locked: true },
    });
    const tracks = save(timeline);
    const flags = (id: string) => {
      const track = tracks.video.find((entry) => 'id' in entry && entry.id === id);
      return track !== undefined && 'disabled' in track ? [track.disabled, track.locked] : null;
    };
    expect(flags('note')).toEqual([true, true]);
    expect(flags('video')).toEqual([true, false]);
  });

  it('puts the place of a structure track the project lacks where a new time line has it', () => {
    const roles = (timeline: EditTimeline) =>
      save(timeline).video.map((track) => ('role' in track ? track.role : track.id));
    // No Cards track (the user turned the cards off and deleted it): the cards go over the
    // HUD and the widgets and under the user's own tracks, not under the background.
    const noCards = base();
    noCards.video = noCards.video.filter((track) => track.id !== 'cards');
    const list = roles(noCards);
    const cards = list.indexOf('cards');
    expect(cards).toBeGreaterThan(list.indexOf('playfield'));
    expect(cards).toBeGreaterThan(list.indexOf('background'));
    const overlay = list.indexOf('note');
    expect(overlay).toBeGreaterThan(cards);
    expect(list.indexOf('skin-score')).toBeLessThan(cards);
    // No playfield and no background either: background at the bottom, the playfield over it.
    const bare = base();
    bare.video = bare.video.filter(
      (track) => !['cards', 'playfield', 'background'].includes(track.id),
    );
    const order = roles(bare);
    expect(order.slice(0, 2)).toEqual(['background', 'playfield']);
    expect(order.indexOf('cards')).toBeGreaterThan(1);
  });

  it('saves a place for the playfield whatever its track still holds', () => {
    const placed = (timeline: EditTimeline) => {
      const saved = save(timeline);
      const assets = timelineAssets(timeline);
      const check = () => checkLayoutPresetTracks(saved, 'tracks', { looks: 'stored', assets });
      expect(firstProblem(check)).toBe(null);
      return playfieldPlaceOf(saved, 1)?.transform;
    };
    const emptied = (timeline: EditTimeline): EditTimeline => {
      const track = timeline.video.find(({ id }) => id === 'playfield')!;
      track.clips = track.clips.filter(({ kind }) => kind !== 'playfield');
      return timeline;
    };
    expect(placed(emptied(base()))).toEqual(restingTransform());
    const elsewhere = base();
    const clip = playfieldClipsOf(elsewhere)[0]!;
    clip.transform.rect = { x: 10, y: 20, width: 800, height: 600 };
    emptied(elsewhere).video.push(videoTrack('second-screen', [clip]));
    expect(placed(elsewhere)).toEqual(clip.transform);
  });

  it('saves what a clip reads of the replay as an offset from the playfield', () => {
    const timeline = base();
    const text = elementClip(timeline, 'note-1');
    const level = text.replay;
    expect(level).not.toBeNull();
    const clip = (tracks: ReturnType<typeof save>) =>
      tracks.video
        .flatMap((track) => ('clips' in track ? track.clips : []))
        .find((entry) => entry.id === 'note-1')!;
    // Level with the playfield: no offset.
    expect(clip(save(timeline)).replay).toEqual({ offset: 0 });
    // Out of step by 300 ms of the replay: the offset keeps that.
    text.duration = 10_000;
    text.replay = { inPoint: level!.inPoint + 300 };
    expect(clip(save(timeline)).replay).toEqual({ offset: 300 });
    text.replay = null;
    expect(clip(save(timeline)).replay).toBeNull();
  });
});

describe('layoutPresetTracksOf on a frame grid with no exact binary value', () => {
  it.each([
    ['the shortest clip there is', 100, 0],
    ['a clip its fades fill', 1000, 500],
  ])('keeps %s, wherever it starts', (_name, duration, fade) => {
    const problems: string[] = [];
    for (let frame = 0; frame < 200; frame++) {
      const timeline = projectOf(PROJECT_TRACKS, { facts: CONTEXT.facts.first });
      const track = timeline.video.find((entry) => entry.clips.some((c) => c.kind === 'element'))!;
      const clip = track.clips.find((entry): entry is ElementClip => entry.kind === 'element')!;
      Object.assign(clip, {
        start: frame * (1000 / 60),
        duration,
        fadeInMs: fade,
        fadeOutMs: fade,
      });
      track.clips = [clip];
      track.transitions = [];
      const tracks = layoutPresetTracksOf(timeline, 1000 / 60);
      const problem = firstProblem(() =>
        checkLayoutPresetTracks(tracks, 'tracks', { looks: 'stored', assets: [] }),
      );
      if (problem !== null) problems.push(`frame ${frame}: ${problem}`);
    }
    expect(problems).toEqual([]);
  });
});

describe('layoutPresetTracksOf keyframes', () => {
  const linear = [0, 0, 1, 1] as [number, number, number, number];
  const key = (id: string, at: number, value: number) => ({ id, at, value, curve: linear });

  function keyed(): EditTimeline {
    const timeline = base();
    // The text fades in over its first second.
    elementClip(timeline, 'note-1').transform.opacity = {
      value: 1,
      keys: [key('k1', 0, 0), key('k2', 1000, 1)],
    };
    return timeline;
  }

  it('keeps a clip’s keyframes', () => {
    const track = save(keyed()).video.find((entry) => 'id' in entry && entry.id === 'note');
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    expect(clip?.transform.opacity.keys.map((k) => [k.at, k.value])).toEqual([
      [0, 0],
      [1000, 1],
    ]);
    // Properties without keys are as they were.
    expect(clip?.transform.scale).toEqual({ value: 1, keys: [] });
  });
});

import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { layoutPresetTracksOf, savableTree } from '../src/edit/preset-tracks-save.ts';
import type { SaveTracksInput, TracksSelection } from '../src/edit/preset-tracks-save.ts';
import { timelineAssets } from '../src/edit/media-assets.ts';
import { checkLayoutPresetTracks } from '../src/layout-preset/check-layout-preset-tracks.ts';
import { firstProblem } from '../src/field-checks.ts';
import { audioTrack, CLIP_FILE, facts, fullSelection, media } from './edit-fixtures.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';

const CONTEXT: EditContext = {
  facts: facts({}),
  frameMs: 20,
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  mediaLengths: new Map(),
  resolvedRects: new Map(),
};

/**
 * The time line of a new project on the test tracks (HUD, widgets and overlays in folders), with
 * the sound of the video: a clip on a track `voice`, linked to the video clip.
 */
function base(): EditTimeline {
  const timeline = projectOf(PROJECT_TRACKS, { facts: CONTEXT.facts });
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

function save(
  timeline: EditTimeline,
  select: (all: TracksSelection) => TracksSelection = (all) => all,
  extra: Partial<SaveTracksInput> = {},
) {
  const result = layoutPresetTracksOf({
    timeline,
    selection: select(fullSelection(savableTree(timeline))),
    keepKeyframes: true,
    context: CONTEXT,
    ...extra,
  });
  return result;
}

/** `all` without the tracks `ids` (their clips go with them). */
function without(timeline: EditTimeline, ...ids: string[]) {
  return (all: TracksSelection): TracksSelection => {
    const clips = new Set(all.clips);
    for (const track of [...timeline.video, ...timeline.audio]) {
      if (ids.includes(track.id)) for (const clip of track.clips) clips.delete(clip.id);
    }
    return { tracks: new Set([...all.tracks].filter((id) => !ids.includes(id))), clips };
  };
}

const elementClip = (timeline: EditTimeline, id: string): ElementClip =>
  timeline.video.flatMap((track) => track.clips).find((clip) => clip.id === id) as ElementClip;

describe('savableTree', () => {
  it('lists the element and sound tracks under their groups, not the structure', () => {
    const entries = savableTree(base());
    const groups = entries.flatMap((entry) => (entry.group === null ? [] : [entry.group.id]));
    expect(groups).toEqual(['overlays', 'widgets', 'skin-hud']);
    const ids = entries.flatMap((entry) => entry.tracks.map((track) => track.id));
    expect(ids).not.toContain('playfield');
    expect(ids).not.toContain('cards');
    expect(ids).not.toContain('gameplay-audio');
    expect(ids).not.toContain('card-music');
    // Top of the screen first: the overlays are the highest tracks, the video's sound is last.
    expect(ids[0]).toBe('note');
    expect(ids[ids.length - 1]).toBe('voice');
  });

  it('names the partners of a linked clip, all of its link', () => {
    const tracks = savableTree(base()).flatMap((entry) => entry.tracks);
    const video = tracks.find((track) => track.id === 'video')!.clips[0]!;
    const sound = tracks.find((track) => track.id === 'voice')!.clips[0]!;
    expect(video.partners).toEqual([{ id: 'voice-1', name: 'clip.mp4' }]);
    expect(sound.name).toBe('clip.mp4');
    expect(sound.partners.map((partner) => partner.id)).toEqual(['video-1']);
    expect(tracks.find((track) => track.id === 'note')!.clips[0]!.partners).toEqual([]);
    // A link of three: each names the other two.
    const timeline = base();
    const link = timeline.links.find((entry) => entry.id === 'link-video-1')!;
    link.clips = [...link.clips, 'note-1'].sort();
    const three = savableTree(timeline).flatMap((entry) => entry.tracks);
    const first = three.find((track) => track.id === 'video')!.clips[0]!;
    expect(first.partners.map((partner) => partner.id).sort()).toEqual(['note-1', 'voice-1']);
  });

  it('leaves out a track that holds a clip of the play, which is the user’s cut', () => {
    const cut = base();
    const main = cut.video.find((track) => track.id === 'playfield')!;
    cut.video.push({
      ...main,
      id: 'pip',
      group: null,
      clips: [main.clips.find((clip) => clip.kind === 'playfield')!],
    });
    expect(
      savableTree(cut).flatMap((entry) => entry.tracks.map((track) => track.id)),
    ).not.toContain('pip');
  });
});

describe('layoutPresetTracksOf', () => {
  it('saves every track with the structure as places, and passes the layout preset check', () => {
    const timeline = base();
    const { tracks, dissolved, droppedLinks } = save(timeline);
    const assets = timelineAssets(tracks);
    expect(dissolved).toEqual([]);
    expect(droppedLinks).toBe(0);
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
    const { tracks } = save(base());
    const track = tracks.video.find((entry) => 'id' in entry && entry.id === 'note');
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    // A passed play: its end is both the play's and the gameplay's; the clip is saved as the
    // built-in presets make theirs, from the start of the play to where it ends.
    expect(clip?.timing).toMatchObject({ start: { to: 'gameplayStart', offset: 0 } });
    expect(clip?.timing.end).toMatchObject({ offset: 0 });
  });

  it('leaves out an unticked track and the clip and link that go with it', () => {
    const timeline = base();
    const { tracks, droppedLinks } = save(timeline, without(timeline, 'voice'));
    expect(tracks.audio.map((track) => ('role' in track ? track.role : track.id))).toEqual([
      'gameplayAudio',
      'cardMusic',
    ]);
    expect(tracks.links).toEqual([]);
    expect(droppedLinks).toBe(1);
    expect(tracks.video.some((track) => 'id' in track && track.id === 'video')).toBe(true);
  });

  it('leaves out an unticked clip of a ticked track', () => {
    const timeline = base();
    const { tracks, droppedLinks } = save(timeline, (all) => {
      const clips = new Set(all.clips);
      clips.delete('voice-1');
      return { tracks: all.tracks, clips };
    });
    const sound = tracks.audio.find((track) => 'id' in track && track.id === 'voice');
    expect(sound !== undefined && 'clips' in sound ? sound.clips : null).toEqual([]);
    expect(droppedLinks).toBe(1);
  });

  it('saves a group of one track as a plain track', () => {
    const timeline = base();
    const result = save(timeline, without(timeline, 'text', 'note'));
    expect(result.dissolved).toEqual([{ id: 'overlays', name: 'Overlays' }]);
    expect(result.tracks.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets']);
    const track = result.tracks.video.find((entry) => 'id' in entry && entry.id === 'video');
    expect(track !== undefined && 'group' in track ? track.group : 'missing').toBeNull();
  });

  it('does not save a group none of whose tracks are saved', () => {
    const timeline = base();
    const result = save(timeline, without(timeline, 'video', 'text', 'note'));
    expect(result.tracks.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets']);
    expect(result.dissolved).toEqual([]);
  });

  it('saves a group as a folder with no values, leaving the unticked tracks out', () => {
    const timeline = base();
    const result = save(timeline, without(timeline, 'pp'));
    const group = result.tracks.groups.find((entry) => entry.id === 'widgets');
    expect(group).toEqual(timeline.groups.find((entry) => entry.id === 'widgets'));
    expect(result.tracks.video.some((track) => 'id' in track && track.id === 'pp')).toBe(false);
  });

  it('keeps the flags of the tracks, whether a group row set them or not', () => {
    let timeline = base();
    timeline = edit(timeline, { op: 'setGroup', group: 'overlays', patch: { disabled: true } });
    timeline = edit(timeline, {
      op: 'setTrack',
      track: 'note',
      patch: { locked: true },
    });
    const { tracks } = save(timeline);
    const flags = (id: string) => {
      const track = tracks.video.find((entry) => 'id' in entry && entry.id === id);
      return track !== undefined && 'disabled' in track ? [track.disabled, track.locked] : null;
    };
    expect(flags('note')).toEqual([true, true]);
    expect(flags('video')).toEqual([true, false]);
  });

  it('puts the place of a structure track the project lacks where a new time line has it', () => {
    const roles = (timeline: EditTimeline) =>
      save(timeline).tracks.video.map((track) => ('role' in track ? track.role : track.id));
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

  it('saves what a clip reads of the replay as an offset from the playfield', () => {
    const timeline = base();
    const text = elementClip(timeline, 'note-1');
    const level = text.replay;
    expect(level).not.toBeNull();
    const clip = (tracks: ReturnType<typeof save>['tracks']) =>
      tracks.video
        .flatMap((track) => ('clips' in track ? track.clips : []))
        .find((entry) => entry.id === 'note-1')!;
    // Level with the playfield: no offset.
    expect(clip(save(timeline).tracks).replay).toEqual({ offset: 0 });
    // Out of step by 300 ms of the replay: the offset keeps that.
    text.duration = 10_000;
    text.replay = { inPoint: level!.inPoint + 300 };
    expect(clip(save(timeline).tracks).replay).toEqual({ offset: 300 });
    text.replay = null;
    expect(clip(save(timeline).tracks).replay).toBeNull();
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

  it('keeps a clip’s keyframes when asked', () => {
    const track = save(keyed()).tracks.video.find((entry) => 'id' in entry && entry.id === 'note');
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    expect(clip?.transform.opacity.keys.map((k) => [k.at, k.value])).toEqual([
      [0, 0],
      [1000, 1],
    ]);
  });

  it('takes the value where the clip starts when not keeping them', () => {
    const track = save(keyed(), undefined, { keepKeyframes: false }).tracks.video.find(
      (entry) => 'id' in entry && entry.id === 'note',
    );
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    expect(clip?.transform.opacity).toEqual({ value: 0, keys: [] });
    // Properties without keys are as they were.
    expect(clip?.transform.scale).toEqual({ value: 1, keys: [] });
  });
});

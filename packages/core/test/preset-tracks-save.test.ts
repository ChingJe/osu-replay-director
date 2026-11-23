import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { layoutPresetTracksOf, savableTree } from '../src/edit/preset-tracks-save.ts';
import type { SaveTracksInput, TracksSelection } from '../src/edit/preset-tracks-save.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { timelineAssets } from '../src/edit/media-assets.ts';
import { checkLayoutPresetTracks } from '../src/layout-preset/check-layout-preset-tracks.ts';
import { firstProblem } from '../src/field-checks.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import { facts, fullSelection, layoutWithMedia } from './edit-fixtures.ts';

const LAYOUT: VideoLayout = layoutWithMedia();
const CONTEXT: EditContext = {
  facts: facts({}),
  frameMs: 20,
  mediaLengths: new Map(),
  resolvedRects: new Map(
    LAYOUT.elements.map((element) => [
      element.id,
      element.rect ?? { x: 0, y: 0, width: 200, height: 100 },
    ]),
  ),
};

/** The time line of a new project on the test layout: HUD, widgets and overlays in folders. */
function base(): EditTimeline {
  const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  return buildEditTimeline({ rules, layout: LAYOUT, tracks: null, facts: CONTEXT.facts });
}

function edit(timeline: EditTimeline, change: TimelineEdit): EditTimeline {
  const result = applyEdit(timeline, LAYOUT, change, CONTEXT);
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
    layout: LAYOUT,
    selection: select(fullSelection(savableTree(timeline, LAYOUT))),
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
    const entries = savableTree(base(), LAYOUT);
    const groups = entries.flatMap((entry) => (entry.group === null ? [] : [entry.group.id]));
    expect(groups).toEqual(['overlays', 'widgets', 'skin-hud']);
    const ids = entries.flatMap((entry) => entry.tracks.map((track) => track.id));
    expect(ids).not.toContain('playfield');
    expect(ids).not.toContain('cards');
    expect(ids).not.toContain('gameplay-audio');
    expect(ids).not.toContain('card-music');
    // Top of the screen first: the overlays are the highest tracks, the video's sound is last.
    expect(ids[0]).toBe('element-25');
    expect(ids[ids.length - 1]).toBe('element-24-audio');
  });

  it('names the partners of a linked clip, all of its link', () => {
    const tracks = savableTree(base(), LAYOUT).flatMap((entry) => entry.tracks);
    const video = tracks.find((track) => track.id === 'element-24')!.clips[0]!;
    const sound = tracks.find((track) => track.id === 'element-24-audio')!.clips[0]!;
    expect(video.partners).toEqual([{ id: 'element-24-audio-1', name: 'Video sound' }]);
    expect([video.elementId, sound.elementId]).toEqual(['custom-video', 'custom-video']);
    expect(sound.partners.map((partner) => partner.id)).toEqual(['element-24-1']);
    expect(tracks.find((track) => track.id === 'element-25')!.clips[0]!.partners).toEqual([]);
    // A link of three: each names the other two.
    const timeline = base();
    const link = timeline.links.find((entry) => entry.id === 'link-element-24-1')!;
    link.clips = [...link.clips, 'element-25-1'].sort();
    const three = savableTree(timeline, LAYOUT).flatMap((entry) => entry.tracks);
    const first = three.find((track) => track.id === 'element-24')!.clips[0]!;
    expect(first.partners.map((partner) => partner.id).sort()).toEqual([
      'element-24-audio-1',
      'element-25-1',
    ]);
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
      savableTree(cut, LAYOUT).flatMap((entry) => entry.tracks.map((track) => track.id)),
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
    expect(assets).toEqual([]);
    expect(tracks.video.map((track) => ('role' in track ? track.role : track.id))).toEqual(
      timeline.video.map((track) => track.id),
    );
    expect(tracks.audio.map((track) => ('role' in track ? track.role : track.id))).toEqual([
      'gameplayAudio',
      'cardMusic',
      'element-24-audio',
    ]);
    // Only the link between two saved clips; the play's and the cards' links are the rules'.
    expect(tracks.links.map((link) => link.id)).toEqual(['link-element-24-1']);
    expect(tracks.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets', 'overlays']);
    expect(
      firstProblem(() => checkLayoutPresetTracks(tracks, 'tracks', { layout: LAYOUT, assets })),
    ).toBe(null);
  });

  it('anchors a clip over the whole play to both ends of the play', () => {
    const { tracks } = save(base());
    const track = tracks.video.find((entry) => 'id' in entry && entry.id === 'element-25');
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    expect(clip?.timing).toEqual({
      start: { to: 'gameplayStart', offset: 0 },
      end: { to: 'gameplayEnd', offset: 0 },
    });
  });

  it('leaves out an unticked track and the clip and link that go with it', () => {
    const timeline = base();
    const { tracks, droppedLinks } = save(timeline, without(timeline, 'element-24-audio'));
    expect(tracks.audio.map((track) => ('role' in track ? track.role : track.id))).toEqual([
      'gameplayAudio',
      'cardMusic',
    ]);
    expect(tracks.links).toEqual([]);
    expect(droppedLinks).toBe(1);
    expect(tracks.video.some((track) => 'id' in track && track.id === 'element-24')).toBe(true);
  });

  it('leaves out an unticked clip of a ticked track', () => {
    const timeline = base();
    const { tracks, droppedLinks } = save(timeline, (all) => {
      const clips = new Set(all.clips);
      clips.delete('element-24-audio-1');
      return { tracks: all.tracks, clips };
    });
    const sound = tracks.audio.find((track) => 'id' in track && track.id === 'element-24-audio');
    expect(sound !== undefined && 'clips' in sound ? sound.clips : null).toEqual([]);
    expect(droppedLinks).toBe(1);
  });

  it('saves a group of one track as a plain track', () => {
    const timeline = base();
    const result = save(timeline, without(timeline, 'element-25'));
    expect(result.dissolved).toEqual([{ id: 'overlays', name: 'Overlays' }]);
    expect(result.tracks.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets']);
    const track = result.tracks.video.find((entry) => 'id' in entry && entry.id === 'element-24');
    expect(track !== undefined && 'group' in track ? track.group : 'missing').toBeNull();
  });

  it('does not save a group none of whose tracks are saved', () => {
    const timeline = base();
    const result = save(timeline, without(timeline, 'element-24', 'element-25'));
    expect(result.tracks.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets']);
    expect(result.dissolved).toEqual([]);
  });

  it('saves a group as a folder with no values, leaving the unticked tracks out', () => {
    const timeline = base();
    const result = save(timeline, without(timeline, 'element-9'));
    const group = result.tracks.groups.find((entry) => entry.id === 'widgets');
    expect(group).toEqual(timeline.groups.find((entry) => entry.id === 'widgets'));
    expect(result.tracks.video.some((track) => 'id' in track && track.id === 'element-9')).toBe(
      false,
    );
  });

  it('keeps the flags and the priority of the tracks, whether a group row set them or not', () => {
    let timeline = base();
    timeline = edit(timeline, { op: 'setGroup', group: 'overlays', patch: { disabled: true } });
    timeline = edit(timeline, {
      op: 'setTrack',
      track: 'element-25',
      patch: { priority: -3, locked: true },
    });
    const { tracks } = save(timeline);
    const flags = (id: string) => {
      const track = tracks.video.find((entry) => 'id' in entry && entry.id === id);
      return track !== undefined && 'priority' in track
        ? [track.disabled, track.priority, track.locked]
        : null;
    };
    expect(flags('element-25')).toEqual([true, -3, true]);
    expect(flags('element-24')).toEqual([true, null, false]);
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
    const overlay = list.indexOf('element-25');
    expect(overlay).toBeGreaterThan(cards);
    expect(list.indexOf('element-2')).toBeLessThan(cards);
    // No playfield and no background either: background at the bottom, the playfield over it.
    const bare = base();
    bare.video = bare.video.filter(
      (track) => !['cards', 'playfield', 'background'].includes(track.id),
    );
    const order = roles(bare);
    expect(order.slice(0, 2)).toEqual(['background', 'playfield']);
    expect(order.indexOf('cards')).toBeGreaterThan(1);
    expect(
      firstProblem(() =>
        checkLayoutPresetTracks(save(bare).tracks, 'tracks', { layout: LAYOUT, assets: [] }),
      ),
    ).toBeNull();
  });

  it('saves what a clip reads of the replay as an offset from the playfield', () => {
    const timeline = base();
    const text = elementClip(timeline, 'element-25-1');
    const level = text.replay;
    expect(level).not.toBeNull();
    const clip = (tracks: ReturnType<typeof save>['tracks']) =>
      tracks.video
        .flatMap((track) => ('clips' in track ? track.clips : []))
        .find((entry) => entry.id === 'element-25-1')!;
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
    elementClip(timeline, 'element-25-1').transform.opacity = {
      value: 1,
      keys: [key('k1', 0, 0), key('k2', 1000, 1)],
    };
    return timeline;
  }

  it('keeps a clip’s keyframes when asked', () => {
    const track = save(keyed()).tracks.video.find(
      (entry) => 'id' in entry && entry.id === 'element-25',
    );
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    expect(clip?.transform.opacity.keys.map((k) => [k.at, k.value])).toEqual([
      [0, 0],
      [1000, 1],
    ]);
  });

  it('takes the value where the clip starts when not keeping them', () => {
    const track = save(keyed(), undefined, { keepKeyframes: false }).tracks.video.find(
      (entry) => 'id' in entry && entry.id === 'element-25',
    );
    const clip = track !== undefined && 'clips' in track ? track.clips[0]! : null;
    expect(clip?.transform.opacity).toEqual({ value: 0, keys: [] });
    // Properties without keys are as they were.
    expect(clip?.transform.scale).toEqual({ value: 1, keys: [] });
  });
});

import { describe, expect, it } from 'vitest';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  MediaAudioClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { audioTrack, videoTrack } from '../src/edit/element-tracks.ts';
import { soundPicks } from '../src/edit/file-media.ts';
import type { FileItem, MediaItem, SoundPick } from '../src/edit/file-media.ts';
import type { ProjectMediaParams } from '../src/edit/project-media.ts';
import { EDIT_LIMITS, MAX_VIDEO_MS } from '../src/edit/limits.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, EditResult } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { defaultLayout } from '../src/layout/layout.ts';
import type { PlacedElement, VideoLayout } from '../src/layout/layout.ts';
import { FACTS } from './edit-fixtures.ts';

/** The file the video element shows: a minute long. */
const VIDEO_FILE = 'f'.repeat(64);

const PARAMS: ProjectMediaParams = {
  rules: DEFAULT_TIMELINE_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};
const CONTEXT: EditContext = {
  facts: FACTS,
  frameMs: 20,
  mediaLengths: new Map([[VIDEO_FILE, 60_000]]),
  resolvedRects: new Map(),
};

/** The default layout with a video element and a picture element of the user's. */
function layoutWithFiles(): VideoLayout {
  const base = defaultLayout();
  const own = (id: string, type: 'video' | 'image', name: string): PlacedElement => ({
    ...base.elements.find((element) => element.type === 'playfield')!,
    id,
    type,
    name,
    styleId: type === 'video' ? 'video.default' : 'image.default',
    options: type === 'video' ? { file: VIDEO_FILE } : {},
    rect: { x: 100, y: 100, width: 640, height: 360 },
    rotation: 15,
    opacity: 0.5,
    scenes: ['gameplay'],
  });
  return {
    elements: [
      ...base.elements,
      own('custom-1', 'video', 'Face cam'),
      own('custom-2', 'image', 'Logo'),
    ],
  };
}

const LAYOUT = layoutWithFiles();

function project(): EditTimeline {
  return buildEditTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    // The user's elements are added after the time line was made: they have no clips yet.
    layout: defaultLayout(),
    tracks: null,
    facts: FACTS,
  });
}

function video(
  elementId: string,
  duration: number,
  sounds: readonly SoundPick[] = [],
  inPoint = 0,
): FileItem {
  return { kind: 'element', elementId, inPoint, duration, sounds };
}

function placed(
  timeline: EditTimeline,
  item: MediaItem,
  at: number,
  track: string | null = null,
): Extract<EditResult, { ok: true }> {
  const result = applyEdit(
    timeline,
    LAYOUT,
    { op: 'placeMedia', item, at, track, params: PARAMS },
    CONTEXT,
  );
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result;
}

function refused(timeline: EditTimeline, item: MediaItem, at: number): string {
  const result = applyEdit(
    timeline,
    LAYOUT,
    { op: 'placeMedia', item, at, track: null, params: PARAMS },
    CONTEXT,
  );
  if (result.ok) throw new Error('was not refused');
  return result.reason;
}

/** The clips a placing added, in the order the time line lists them. */
function added(before: EditTimeline, after: EditTimeline) {
  const had = new Set(
    [...before.video, ...before.audio].flatMap((track) => track.clips.map((clip) => clip.id)),
  );
  return [...after.video, ...after.audio].flatMap((track) =>
    track.clips.filter((clip) => !had.has(clip.id)).map((clip) => ({ track, clip })),
  );
}

describe('sound picks of a choice of sound tracks', () => {
  it('is one clip per chosen track, or one that mixes them', () => {
    expect(soundPicks({ tracks: [], mix: false })).toEqual([]);
    expect(soundPicks({ tracks: [0, 2], mix: false })).toEqual([{ stream: 0 }, { stream: 2 }]);
    expect(soundPicks({ tracks: [1, 2], mix: true })).toEqual([{ stream: 1, streams: [1, 2] }]);
    // One track cannot be mixed with anything.
    expect(soundPicks({ tracks: [1], mix: true })).toEqual([{ stream: 1 }]);
  });
});

describe('placeMedia: a picture or a video of the user', () => {
  it('puts a picture on a new track on top, named after its element, outside the groups', () => {
    const base = project();
    const result = placed(base, video('custom-2', 5000), 12_000);
    const [only] = added(base, result.timeline);
    expect(only!.clip).toMatchObject({
      kind: 'element',
      elementId: 'custom-2',
      start: 12_000,
      duration: 5000,
      replay: null,
      media: { inPoint: 0 },
    });
    // It shows the element as the layout has it.
    expect(
      (only!.clip as { transform: { rect: unknown; rotation: { value: number } } }).transform,
    ).toMatchObject({ rect: { x: 100, y: 100, width: 640, height: 360 }, rotation: { value: 15 } });
    expect(only!.track.name).toBe('Logo');
    expect(only!.track.group).toBeNull();
    expect(result.timeline.video.at(-1)!.id).toBe(only!.track.id);
    expect(result.timeline.video.length).toBe(base.video.length + 1);
    expect(result.select).toEqual([only!.clip.id]);
    expect(result.timeline.links).toEqual(base.links);
    expect(result.history).toBe(true);
    expect(result.notes).toMatchObject({ pointedBusy: false, trimmedAtMax: false, soundClips: 0 });
  });

  it('keeps the file in point and puts a clip of the file’s part, from a frame', () => {
    const base = project();
    const result = placed(base, video('custom-1', 8000, [], 61_000), 12_010);
    const [only] = added(base, result.timeline);
    expect(only!.clip).toMatchObject({ start: 12_020, media: { inPoint: 61_000 }, duration: 8000 });
  });

  it('puts a clip on each sound track of a video, all linked to it, on tracks of their own', () => {
    const base = project();
    const result = placed(base, video('custom-1', 30_000, [{ stream: 0 }, { stream: 1 }]), 5000);
    const clips = added(base, result.timeline);
    expect(clips.map(({ clip }) => clip.kind)).toEqual(['element', 'media', 'media']);
    const [picture, first, second] = clips;
    expect(picture!.track.kind).toBe('video');
    expect(first!.track.id).not.toBe(second!.track.id);
    for (const [n, entry] of [first!, second!].entries()) {
      expect(entry.clip).toMatchObject({
        kind: 'media',
        source: { kind: 'element', elementId: 'custom-1' },
        stream: n,
        start: 5000,
        duration: 30_000,
        inPoint: 0,
        loop: false,
      });
      expect(entry.track.kind).toBe('audio');
      expect(entry.track.group).toBeNull();
    }
    // One link holds the three.
    expect(result.timeline.links).toHaveLength(base.links.length + 1);
    const link = result.timeline.links.find((candidate) =>
      candidate.clips.includes(picture!.clip.id),
    )!;
    expect([...link.clips].sort()).toEqual(clips.map(({ clip }) => clip.id).sort());
    expect(link.fadesLinked).toBe(true);
    expect(result.notes!.soundClips).toBe(2);
    expect(result.notes!.where).toHaveLength(3);
  });

  it('puts the sound tracks mixed into one clip', () => {
    const base = project();
    const result = placed(
      base,
      video('custom-1', 10_000, soundPicks({ tracks: [0, 1], mix: true })),
      0,
    );
    const sounds = added(base, result.timeline).filter(({ clip }) => clip.kind === 'media');
    expect(sounds).toHaveLength(1);
    expect(sounds[0]!.clip).toMatchObject({ stream: 0, streams: [0, 1] });
  });

  it('puts a second video on the tracks the first holds when the time is free, else on new ones', () => {
    const base = project();
    const first = placed(base, video('custom-1', 10_000, [{ stream: 0 }]), 0);
    const later = placed(first.timeline, video('custom-1', 5000, [{ stream: 0 }]), 20_000);
    const firstTracks = added(base, first.timeline).map(({ track }) => track.id);
    const laterTracks = added(first.timeline, later.timeline).map(({ track }) => track.id);
    expect(laterTracks).toEqual(firstTracks);
    expect(later.timeline.video.length).toBe(first.timeline.video.length);
    expect(later.timeline.audio.length).toBe(first.timeline.audio.length);
    expect(later.notes!.where.some((where) => where.includes('new track'))).toBe(false);
    // Over the first one: a track above the picture track, a sound track after the sound track.
    const over = placed(first.timeline, video('custom-1', 5000, [{ stream: 0 }]), 2000);
    const [picture, sound] = added(first.timeline, over.timeline);
    expect(picture!.track.id).not.toBe(firstTracks[0]);
    expect(over.timeline.video.indexOf(picture!.track as never)).toBe(
      over.timeline.video.findIndex((track) => track.id === firstTracks[0]) + 1,
    );
    expect(over.timeline.audio.indexOf(sound!.track as AudioTrack)).toBe(
      over.timeline.audio.findIndex((track) => track.id === firstTracks[1]) + 1,
    );
  });

  it('puts a new track above a group that holds the topmost one of its sort, not inside it', () => {
    const base = project();
    const first = placed(base, video('custom-2', 5000), 0);
    const trackId = added(base, first.timeline)[0]!.track.id;
    const grouped = structuredClone(first.timeline);
    grouped.groups.push({ id: 'folder', kind: 'video', name: 'Folder', collapsed: false });
    const index = grouped.video.findIndex((track) => track.id === trackId);
    const second = videoTrack('other', 'Other', []);
    second.group = 'folder';
    grouped.video[index]!.group = 'folder';
    grouped.video.splice(index, 0, second);
    const result = placed(grouped, video('custom-2', 5000), 1000);
    const made = added(grouped, result.timeline)[0]!.track;
    expect(made.group).toBeNull();
    expect(result.timeline.video.indexOf(made as never)).toBe(index + 2);
  });

  it('drops on the pointed track when it is free and of the right kind, and says when it is not', () => {
    const base = project();
    const first = placed(base, video('custom-2', 5000), 0);
    const overlay = added(base, first.timeline)[0]!.track.id;
    const free = placed(first.timeline, video('custom-2', 5000), 9000, overlay);
    expect(added(first.timeline, free.timeline)[0]!.track.id).toBe(overlay);
    expect(free.notes!.pointedBusy).toBe(false);
    const busy = placed(first.timeline, video('custom-2', 5000), 1000, overlay);
    expect(added(first.timeline, busy.timeline)[0]!.track.id).not.toBe(overlay);
    expect(busy.notes!.pointedBusy).toBe(true);
    // Any track will do, the playfield's too, when it is free there.
    const gap = clipEnd(base.video.find((t) => t.id === 'playfield')!.clips.at(-1)!, 1) + 2000;
    const onPlay = placed(base, video('custom-2', 1000), gap, 'playfield');
    expect(added(base, onPlay.timeline)[0]!.track.id).toBe('playfield');
    // A locked track is not used.
    const locked = structuredClone(first.timeline);
    locked.video.find((track) => track.id === overlay)!.locked = true;
    const skipped = placed(locked, video('custom-2', 5000), 9000, overlay);
    expect(added(locked, skipped.timeline)[0]!.track.id).not.toBe(overlay);
    expect(skipped.notes!.pointedBusy).toBe(true);
  });

  it('does not overlap, push or change anything that was there', () => {
    const base = project();
    const result = placed(base, video('custom-1', 60_000, [{ stream: 0 }, { stream: 1 }]), 3000);
    for (const before of [...base.video, ...base.audio]) {
      const now = [...result.timeline.video, ...result.timeline.audio].find(
        (track) => track.id === before.id,
      )!;
      for (const clip of before.clips) expect(now.clips).toContainEqual(clip);
    }
  });

  it('puts the sound clips of a video that has only some tracks room for where they fit', () => {
    const base = project();
    const crowded = structuredClone(base);
    while (crowded.audio.length < EDIT_LIMITS.audioTracks - 1) {
      crowded.audio.push(audioTrack(`pad-${crowded.audio.length}`, '', []));
    }
    const result = placed(crowded, video('custom-1', 10_000, [{ stream: 0 }, { stream: 1 }]), 500);
    expect(result.notes).toMatchObject({ soundClips: 1, skippedSounds: [1] });
    expect(result.timeline.audio).toHaveLength(EDIT_LIMITS.audioTracks);
    // The picture and the one sound are linked.
    expect(added(crowded, result.timeline).map(({ clip }) => clip.kind)).toEqual([
      'element',
      'media',
    ]);
    expect(result.timeline.links).toHaveLength(crowded.links.length + 1);
    // With no room at all the picture still goes, alone.
    const full = structuredClone(crowded);
    full.audio.push(audioTrack('pad-last', '', []));
    const none = placed(full, video('custom-1', 10_000, [{ stream: 0 }, { stream: 1 }]), 500);
    expect(none.notes).toMatchObject({ soundClips: 0, skippedSounds: [0, 1] });
    expect(added(full, none.timeline).map(({ clip }) => clip.kind)).toEqual(['element']);
    expect(none.timeline.links).toEqual(full.links);
  });

  it('cuts a clip at the longest video, and refuses when there is no room', () => {
    const base = project();
    const result = placed(base, video('custom-1', 60_000, [{ stream: 0 }]), MAX_VIDEO_MS - 5000);
    const clips = added(base, result.timeline);
    expect(clips.map(({ clip }) => clipEnd(clip, 1))).toEqual([MAX_VIDEO_MS, MAX_VIDEO_MS]);
    expect(result.notes!.trimmedAtMax).toBe(true);
    expect(placed(base, video('custom-1', 1000), 0).notes!.trimmedAtMax).toBe(false);
    expect(refused(base, video('custom-1', 1000), MAX_VIDEO_MS - 20)).toMatch(/no room/);
  });

  it('refuses an element the layout does not have', () => {
    expect(refused(project(), video('custom-9', 1000), 0)).toMatch(/no such element/);
  });
});

describe('a placed video slips with the clips linked to it that cover the same time', () => {
  const placedWithSounds = () => {
    const base = project();
    const result = placed(
      base,
      video('custom-1', 30_000, [{ stream: 0 }, { stream: 1 }], 10_000),
      5000,
    );
    const [picture, first, second] = added(base, result.timeline);
    return {
      timeline: result.timeline,
      picture: picture!.clip,
      first: first!.clip,
      second: second!.clip,
    };
  };
  const inPointOf = (timeline: EditTimeline, id: string): number =>
    [...timeline.video, ...timeline.audio]
      .flatMap((track): (VideoClip | AudioClip)[] => track.clips)
      .map((clip) => ({
        id: clip.id,
        in: 'media' in clip ? clip.media.inPoint : 'inPoint' in clip ? clip.inPoint : 0,
      }))
      .find((entry) => entry.id === id)!.in;

  it('slips the picture and every sound clip together, as one step', () => {
    const { timeline, picture, first, second } = placedWithSounds();
    const result = applyEdit(
      timeline,
      LAYOUT,
      { op: 'setClip', clip: picture.id, patch: { inPoint: 25_000 }, alone: false },
      CONTEXT,
    );
    if (!result.ok) throw new Error(result.reason);
    expect([picture, first, second].map((clip) => inPointOf(result.timeline, clip.id))).toEqual([
      25_000, 25_000, 25_000,
    ]);
    // Alone, only the picture slips.
    const alone = applyEdit(
      timeline,
      LAYOUT,
      { op: 'setClip', clip: picture.id, patch: { inPoint: 25_000 }, alone: true },
      CONTEXT,
    );
    if (!alone.ok) throw new Error(alone.reason);
    expect([picture, first, second].map((clip) => inPointOf(alone.timeline, clip.id))).toEqual([
      25_000, 10_000, 10_000,
    ]);
  });

  it('stops at the end of the file for the picture and for the sounds that follow it', () => {
    // 30 s of a 60 s file, from second 10: the in-point goes up to 30 s and no further.
    const { timeline, picture, first, second } = placedWithSounds();
    const slipTo = (to: number) => {
      const result = applyEdit(
        timeline,
        LAYOUT,
        { op: 'setClip', clip: picture.id, patch: { inPoint: to }, alone: false },
        CONTEXT,
      );
      if (!result.ok) throw new Error(result.reason);
      return [picture, first, second].map((clip) => inPointOf(result.timeline, clip.id));
    };
    expect(slipTo(45_000)).toEqual([30_000, 30_000, 30_000]);
    expect(slipTo(-5000)).toEqual([0, 0, 0]);
    expect(slipTo(20_000)).toEqual([20_000, 20_000, 20_000]);
  });

  it('keeps every linked clip within its own file when their in-points differ a little', () => {
    const { timeline, picture, first, second } = placedWithSounds();
    const offset = (by: number): EditTimeline => {
      const moved = structuredClone(timeline);
      for (const track of moved.audio) {
        for (const clip of track.clips) {
          if (clip.id === first.id && clip.kind === 'media') clip.inPoint += by;
        }
      }
      return moved;
    };
    const slipTo = (base: EditTimeline, to: number) => {
      const result = applyEdit(
        base,
        LAYOUT,
        { op: 'setClip', clip: picture.id, patch: { inPoint: to }, alone: false },
        CONTEXT,
      );
      if (!result.ok) throw new Error(result.reason);
      return [picture, first, second].map((clip) => inPointOf(result.timeline, clip.id));
    };
    // The sound is 20 ms ahead: at the far end the whole shift stops 20 ms early, at its boundary.
    expect(slipTo(offset(20), 55_000)).toEqual([29_980, 30_000, 29_980]);
    // The sound is 20 ms behind: at the start of the files the shift stops where it reaches 0.
    expect(slipTo(offset(-20), 0)).toEqual([20, 0, 20]);
    // Within the room of all of them it is what was asked.
    expect(slipTo(offset(20), 20_000)).toEqual([20_000, 20_020, 20_000]);
    expect(slipTo(offset(-20), 20_000)).toEqual([20_000, 19_980, 20_000]);
  });

  it('stops a picture where its linked sound, from a shorter file, runs out', () => {
    const base = project();
    const result = placed(base, video('custom-1', 30_000, [], 10_000), 5000);
    const [made] = added(base, result.timeline);
    const voice = { sha256: 'e'.repeat(64), type: 'wav' as const, name: 'voice.wav' };
    const track = applyEdit(
      result.timeline,
      LAYOUT,
      { op: 'addTrack', kind: 'audio', index: result.timeline.audio.length, group: null },
      CONTEXT,
    );
    if (!track.ok) throw new Error(track.reason);
    const withSound = applyEdit(
      track.timeline,
      LAYOUT,
      {
        op: 'addClip',
        track: track.select![0]!,
        clip: {
          kind: 'media',
          start: 5000,
          disabled: false,
          name: null,
          gainDb: 0,
          fadeInMs: 0,
          fadeOutMs: 0,
          volume: [],
          source: { kind: 'asset', asset: voice },
          inPoint: 10_000,
          duration: 30_000,
          stream: 0,
          loop: false,
        },
      },
      CONTEXT,
    );
    if (!withSound.ok) throw new Error(withSound.reason);
    const soundId = withSound.select![0]!;
    const linked = applyEdit(
      withSound.timeline,
      LAYOUT,
      { op: 'link', clips: [made!.clip.id, soundId] },
      CONTEXT,
    );
    if (!linked.ok) throw new Error(linked.reason);
    // The sound's file is 59.99 s, the picture's 60 s.
    const context = {
      ...CONTEXT,
      mediaLengths: new Map([...CONTEXT.mediaLengths, [voice.sha256, 59_990]]),
    };
    const slipped = applyEdit(
      linked.timeline,
      LAYOUT,
      { op: 'setClip', clip: made!.clip.id, patch: { inPoint: 40_000 }, alone: false },
      context,
    );
    if (!slipped.ok) throw new Error(slipped.reason);
    expect(inPointOf(slipped.timeline, made!.clip.id)).toBe(29_990);
    expect(inPointOf(slipped.timeline, soundId)).toBe(29_990);
  });

  it('leaves a sound clip that was trimmed on its own where it was', () => {
    const { timeline, picture, first, second } = placedWithSounds();
    const trimmed = applyEdit(
      timeline,
      LAYOUT,
      { op: 'trim', clips: [first.id], edge: 'end', to: 20_000, alone: true },
      CONTEXT,
    );
    if (!trimmed.ok) throw new Error(trimmed.reason);
    const result = applyEdit(
      trimmed.timeline,
      LAYOUT,
      { op: 'setClip', clip: picture.id, patch: { inPoint: 25_000 }, alone: false },
      CONTEXT,
    );
    if (!result.ok) throw new Error(result.reason);
    expect(inPointOf(result.timeline, picture.id)).toBe(25_000);
    expect(inPointOf(result.timeline, second.id)).toBe(25_000);
    // The shortened one no longer covers the same time, so it keeps showing the part it showed.
    expect(inPointOf(result.timeline, first.id)).toBe(10_000);
  });
});

describe('placing a file leaves the other clips alone', () => {
  const clipsById = (timeline: EditTimeline) =>
    new Map(
      [...timeline.video, ...timeline.audio]
        .flatMap((track): (VideoClip | AudioClip)[] => track.clips)
        .map((clip) => [clip.id, clip]),
    );

  it('does not lengthen the card that ends the video when the file makes the video longer', () => {
    const base = project();
    const end = Math.max(...[...clipsById(base).values()].map((clip) => clipEnd(clip, 1)));
    const result = placed(base, video('custom-1', 20_000, [{ stream: 0 }]), end + 1000);
    const before = clipsById(base);
    const after = clipsById(result.timeline);
    // Every clip that was there is as it was; the only new ones are the file's.
    for (const [id, clip] of before) expect(after.get(id), id).toEqual(clip);
    expect(after.size).toBe(before.size + 2);
    expect(result.timeline.video.flatMap((track) => track.transitions)).toEqual(
      base.video.flatMap((track) => track.transitions),
    );
  });

  it('lengthens the results card, its song and its background together when its right edge is dragged', () => {
    const base = project();
    const results = clipsById(base).get('results')!;
    const to = clipEnd(results, 1) + 30_000;
    const result = applyEdit(
      base,
      LAYOUT,
      { op: 'trim', clips: ['results'], edge: 'end', to, alone: false },
      CONTEXT,
    );
    if (!result.ok) throw new Error(result.reason);
    const after = clipsById(result.timeline);
    expect(clipEnd(after.get('results')!, 1)).toBeCloseTo(to, 6);
    expect(clipEnd(after.get('results-music')!, 1)).toBeCloseTo(to, 6);
    // The background under the card is in its link, so it is lengthened with it.
    expect(clipEnd(after.get('background-results')!, 1)).toBeCloseTo(to, 6);
    // What is not linked to the card stays.
    expect(after.get('background-gameplay')).toEqual(clipsById(base).get('background-gameplay'));
  });
});

describe('placeMedia: a sound file', () => {
  const asset = { sha256: 'a'.repeat(64), type: 'wav', name: 'voice.wav' } as const;
  const sound = (duration: number, sounds: readonly SoundPick[] = [{ stream: 0 }]): MediaItem => ({
    kind: 'sound',
    asset,
    inPoint: 2000,
    duration,
    sounds,
  });

  it('puts a clip of the file on a new sound track after the others', () => {
    const base = project();
    const result = placed(base, sound(15_000), 4000);
    const [only] = added(base, result.timeline);
    expect(only!.clip).toMatchObject({
      kind: 'media',
      source: { kind: 'asset', asset },
      start: 4000,
      inPoint: 2000,
      duration: 15_000,
      stream: 0,
      loop: false,
    });
    expect(result.timeline.audio.at(-1)!.id).toBe(only!.track.id);
    expect(only!.track.name).toBe('');
    expect(result.timeline.links).toEqual(base.links);
  });

  it('is put on the same track again when it is free there, and next to it when not', () => {
    const base = project();
    const first = placed(base, sound(5000), 0);
    const again = placed(first.timeline, sound(5000), 6000);
    expect(added(first.timeline, again.timeline)[0]!.track.id).toBe(
      added(base, first.timeline)[0]!.track.id,
    );
    const over = placed(first.timeline, sound(5000), 1000);
    expect(over.timeline.audio).toHaveLength(first.timeline.audio.length + 1);
    expect(added(first.timeline, over.timeline)[0]!.track.id).not.toBe(
      added(base, first.timeline)[0]!.track.id,
    );
  });

  it('is put on the pointed sound track, and a picture track is not one', () => {
    const base = project();
    const dropped = placed(base, sound(5000), 3000, 'card-music');
    expect(added(base, dropped.timeline)[0]!.track.id).toBe('card-music');
    const wrong = placed(base, sound(5000), 3000, 'cards');
    expect(added(base, wrong.timeline)[0]!.track.kind).toBe('audio');
    expect(wrong.notes!.pointedBusy).toBe(true);
  });

  it('makes a clip for each sound track, each on a track of its own, linked', () => {
    const base = project();
    const result = placed(base, sound(5000, [{ stream: 0 }, { stream: 1 }]), 0);
    const clips = added(base, result.timeline);
    expect(clips.map(({ clip }) => (clip as MediaAudioClip).stream)).toEqual([0, 1]);
    expect(new Set(clips.map(({ track }) => track.id)).size).toBe(2);
    expect(result.timeline.links).toHaveLength(base.links.length + 1);
  });

  it('does not go on a locked sound track it was dropped on, and says so', () => {
    const base = project();
    const first = placed(base, sound(5000), 0);
    const track = added(base, first.timeline)[0]!.track.id;
    const locked = structuredClone(first.timeline);
    locked.audio.find((entry) => entry.id === track)!.locked = true;
    const result = placed(locked, sound(5000), 9000, track);
    expect(added(locked, result.timeline)[0]!.track.id).not.toBe(track);
    expect(result.notes!.pointedBusy).toBe(true);
  });

  it('does not go on a picture track it was dropped on, and says so', () => {
    const result = placed(project(), sound(5000), 3000, 'playfield');
    expect(result.notes!.pointedBusy).toBe(true);
    expect(added(project(), result.timeline)[0]!.track.kind).toBe('audio');
  });

  it('is refused when it has no sound track to play', () => {
    expect(refused(project(), sound(5000, []), 0)).toMatch(/no sound track/);
  });

  it('is refused when no audio track can be added', () => {
    const full = structuredClone(project());
    while (full.audio.length < EDIT_LIMITS.audioTracks) {
      full.audio.push(audioTrack(`pad-${full.audio.length}`, '', []));
    }
    expect(refused(full, sound(5000), 0)).toMatch(/audio tracks/);
  });
});

describe('placeMedia: several files in a row', () => {
  const lengthOf = (clip: AudioClip | VideoClip): number => (clip as { duration: number }).duration;
  const row = (...items: FileItem[]): MediaItem => ({ kind: 'row', items });
  const picture = (duration: number): FileItem => ({
    kind: 'element',
    elementId: 'custom-2',
    inPoint: 0,
    duration,
    sounds: [],
  });

  it('lays the pictures one after another on one track, each from where the last ended', () => {
    const base = project();
    const result = placed(base, row(picture(5000), picture(3000), picture(2000)), 10_000);
    const clips = added(base, result.timeline);
    expect(clips.map(({ clip }) => [clip.start, lengthOf(clip)])).toEqual([
      [10_000, 5000],
      [15_000, 3000],
      [18_000, 2000],
    ]);
    expect(new Set(clips.map(({ track }) => track.id)).size).toBe(1);
    // One step, one new track; no clip is linked to another file's.
    expect(result.timeline.video.length).toBe(base.video.length + 1);
    expect(result.timeline.links).toEqual(base.links);
    expect(result.label).toMatch(/^Add 3 files to /);
    expect(result.select).toEqual(clips.map(({ clip }) => clip.id));
  });

  it('puts the clips of each sound track of the row on one sound track, and links each file by itself', () => {
    const base = project();
    const files = [
      video('custom-1', 4000, [{ stream: 0 }, { stream: 1 }]),
      video('custom-1', 6000, [{ stream: 0 }]),
    ];
    const result = placed(base, row(...files), 0);
    const clips = added(base, result.timeline);
    const pictures = clips.filter(({ clip }) => clip.kind === 'element');
    const sounds = clips.filter(({ clip }) => clip.kind === 'media');
    expect(pictures.map(({ clip }) => clip.start)).toEqual([0, 4000]);
    // Track 0 of both files on one sound track, track 1 of the first on another.
    const byStream = (stream: number) =>
      sounds.filter(({ clip }) => (clip as MediaAudioClip).stream === stream);
    expect(byStream(0).map(({ clip }) => [clip.start, lengthOf(clip)])).toEqual([
      [0, 4000],
      [4000, 6000],
    ]);
    expect(new Set(byStream(0).map(({ track }) => track.id)).size).toBe(1);
    expect(byStream(1)).toHaveLength(1);
    expect(byStream(1)[0]!.track.id).not.toBe(byStream(0)[0]!.track.id);
    // Each file has its own link: the first three clips, the second two.
    const links = result.timeline.links.slice(base.links.length);
    expect(links.map((link) => link.clips.length).sort()).toEqual([2, 3]);
    for (const link of links) expect(link.fadesLinked).toBe(true);
    expect(result.notes!.where).toHaveLength(3);
  });

  it('puts a sound file of the row on the track of the first sound track', () => {
    const base = project();
    const result = placed(
      base,
      row(video('custom-1', 4000, [{ stream: 0 }]), {
        kind: 'sound',
        asset: { sha256: 'a'.repeat(64), type: 'wav', name: 'voice.wav' },
        inPoint: 0,
        duration: 3000,
        sounds: [{ stream: 0 }],
      }),
      2000,
    );
    const sounds = added(base, result.timeline).filter(({ clip }) => clip.kind === 'media');
    expect(sounds.map(({ clip }) => [clip.start, lengthOf(clip)])).toEqual([
      [2000, 4000],
      [6000, 3000],
    ]);
    expect(new Set(sounds.map(({ track }) => track.id)).size).toBe(1);
  });

  it('finds the track for the whole row: the pointed one only when all of it is free', () => {
    const base = project();
    const first = placed(base, row(picture(5000)), 0);
    const track = added(base, first.timeline)[0]!.track.id;
    // Free from 6 s on, but not for a row that runs into the picture at 0.
    const fits = applyEdit(
      first.timeline,
      LAYOUT,
      {
        op: 'placeMedia',
        item: row(picture(2000), picture(2000)),
        at: 6000,
        track,
        params: PARAMS,
      },
      CONTEXT,
    );
    expect(fits.ok && fits.notes!.pointedBusy).toBe(false);
    const runs = applyEdit(
      first.timeline,
      LAYOUT,
      { op: 'placeMedia', item: row(picture(2000), picture(5000)), at: 0, track, params: PARAMS },
      CONTEXT,
    );
    expect(runs.ok && runs.notes!.pointedBusy).toBe(true);
  });

  it('cuts the row at the longest video and leaves out what does not fit', () => {
    const base = project();
    const result = placed(base, row(picture(MAX_VIDEO_MS), picture(5000)), 0);
    const clips = added(base, result.timeline);
    expect(clips).toHaveLength(1);
    expect(result.notes!.trimmedAtMax).toBe(true);
    expect(refused(project(), row(picture(5000)), MAX_VIDEO_MS)).toMatch(/no room/);
    expect(refused(project(), row(), 0)).toMatch(/no file/);
  });
});

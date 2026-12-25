import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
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
import type { AssetRef } from '../src/asset-refs.ts';
import { FACTS } from './edit-fixtures.ts';

/** The file the video element shows: a minute long. */
const VIDEO_FILE = 'f'.repeat(64);

const PARAMS: ProjectMediaParams = {
  cards: builtinSceneChoices(),
  rules: DEFAULT_TIMELINE_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};
const CONTEXT: EditContext = {
  facts: onePlay(FACTS),
  frameMs: 20,
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  fallbackTheme: CLASSIC_THEME,
  fallbackSkin: DEFAULT_PLAYFIELD_SEED,
  mediaLengths: new Map([[VIDEO_FILE, 60_000]]),
  resolvedRects: new Map(),
};

const VIDEO_ASSET: AssetRef = { sha256: VIDEO_FILE, type: 'mp4', name: 'cam.mp4' };
const LOGO_ASSET: AssetRef = { sha256: 'e'.repeat(64), type: 'png', name: 'logo.png' };
const BOX = { x: 100, y: 100, width: 640, height: 360 };

function project(): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });
}

/** A file item: `custom-1` is a video of the user's (named Face cam), `custom-2` a picture (Logo). */
function video(
  key: string,
  duration: number,
  sounds: readonly SoundPick[] = [],
  inPoint = 0,
): FileItem {
  if (key === 'custom-1') {
    return {
      kind: 'video',
      asset: VIDEO_ASSET,
      name: 'Face cam',
      rect: BOX,
      inPoint,
      duration,
      sounds,
    };
  }
  return { kind: 'picture', asset: LOGO_ASSET, name: 'Logo', rect: BOX, inPoint, duration, sounds };
}

function placed(
  timeline: EditTimeline,
  item: MediaItem,
  at: number,
  track: string | null = null,
): Extract<EditResult, { ok: true }> {
  const result = applyEdit(
    timeline,
    { op: 'placeMedia', item, at, track, params: PARAMS },
    CONTEXT,
  );
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result;
}

function refused(timeline: EditTimeline, item: MediaItem, at: number): string {
  const result = applyEdit(
    timeline,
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
  it('puts a picture on a new track on top, named after the item, outside the groups', () => {
    const base = project();
    const result = placed(base, video('custom-2', 5000), 12_000);
    const [only] = added(base, result.timeline);
    expect(only!.clip).toMatchObject({
      kind: 'element',
      type: 'image',
      start: 12_000,
      duration: 5000,
      replay: null,
      media: { inPoint: 0, speed: 1 },
    });
    // It has the box of the item and the picture as its file.
    expect((only!.clip as { transform: { rect: unknown } }).transform).toMatchObject({ rect: BOX });
    expect(only!.clip).toMatchObject({ options: { file: LOGO_ASSET.sha256 } });
    expect(only!.track.name).toBe('Image');
    expect(only!.clip.name).toBe('Logo');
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
    expect(only!.clip).toMatchObject({
      start: 12_020,
      media: { inPoint: 61_000, speed: 1 },
      duration: 8000,
    });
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
        source: { kind: 'asset', asset: VIDEO_ASSET },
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
      speed: 1,
      keepPitch: true,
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
    kind: 'picture',
    asset: LOGO_ASSET,
    name: 'Logo',
    rect: BOX,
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

describe('addVideoSound: the sound of a video placed without it', () => {
  const SOUNDS: SoundPick[] = [{ stream: 0 }, { stream: 1 }];

  function soundOf(timeline: EditTimeline, videoId: string) {
    const video = [...timeline.video.flatMap((track) => track.clips)].find(
      (clip) => clip.id === videoId,
    )!;
    return { video, clips: addedFrom(timeline, video.id) };
  }

  /** The sound clips linked to `videoId`, without their ids. */
  function addedFrom(timeline: EditTimeline, videoId: string): Omit<MediaAudioClip, 'id'>[] {
    const link = timeline.links.find((candidate) => candidate.clips.includes(videoId));
    return timeline.audio
      .flatMap((track) => track.clips)
      .filter(
        (clip): clip is MediaAudioClip => clip.kind === 'media' && !!link?.clips.includes(clip.id),
      )
      .map(({ id: _id, ...rest }) => rest);
  }

  function addSound(timeline: EditTimeline, clip: string, sounds: readonly SoundPick[] = SOUNDS) {
    return applyEdit(
      timeline,
      { op: 'addVideoSound', clip, asset: VIDEO_ASSET, sounds: [...sounds] },
      CONTEXT,
    );
  }

  /** A video placed with no sound; its clip's id. */
  /** The video of the tests, from `inPoint` at `speed`, with the sound tracks `sounds`. */
  function cam(sounds: readonly SoundPick[], inPoint = 0, speed = 1): FileItem {
    return { ...video('custom-1', 20_000, sounds, inPoint), speed } as FileItem;
  }

  /** A video placed with no sound; its clip's id. */
  function silent(inPoint = 0, speed = 1) {
    const base = project();
    const placedVideo = placed(base, cam([], inPoint, speed), 5000);
    const clip = added(base, placedVideo.timeline).find(({ clip }) => clip.kind === 'element')!;
    return { timeline: placedVideo.timeline, id: clip.clip.id };
  }

  it('makes the sound clips placing the video with its sound makes, linked to it', () => {
    const wanted = (() => {
      const base = project();
      const withSound = placed(base, cam(SOUNDS, 3000, 2), 5000);
      const picture = added(base, withSound.timeline).find(({ clip }) => clip.kind === 'element')!;
      return soundOf(withSound.timeline, picture.clip.id).clips;
    })();
    const { timeline, id } = silent(3000, 2);
    expect(wanted).toHaveLength(2);
    expect(addedFrom(timeline, id)).toEqual([]);
    const result = addSound(timeline, id);
    if (!result.ok) throw new Error(result.reason);
    expect(addedFrom(result.timeline, id)).toEqual(wanted);
    expect(result.label).toMatch(/^Add the sound of /);
    expect(result.notes!.soundClips).toBe(2);
    const sounds = added(timeline, result.timeline);
    expect(sounds.map(({ track }) => track.kind)).toEqual(['audio', 'audio']);
    expect(sounds[0]!.track.id).not.toBe(sounds[1]!.track.id);
    const link = result.timeline.links.find((candidate) => candidate.clips.includes(id))!;
    expect(link.clips).toHaveLength(3);
    expect(link.fadesLinked).toBe(true);
  });

  it('mixes the sound tracks into one clip when asked', () => {
    const { timeline, id } = silent();
    const result = addSound(timeline, id, soundPicks({ tracks: [0, 1], mix: true }));
    if (!result.ok) throw new Error(result.reason);
    expect(addedFrom(result.timeline, id)).toMatchObject([{ stream: 0, streams: [0, 1] }]);
  });

  it('plays on a track that is free for it, like a placing does', () => {
    const { timeline, id } = silent();
    const first = addSound(timeline, id, [{ stream: 0 }]);
    if (!first.ok) throw new Error(first.reason);
    const trackOf = (tl: EditTimeline) =>
      tl.audio.find((track) => track.clips.some((clip) => clip.kind === 'media'))!.id;
    // A later video elsewhere in time goes on the same sound track.
    const base = first.timeline;
    const other = placed(base, video('custom-1', 10_000) as FileItem, 40_000);
    const picture = added(base, other.timeline).find(({ clip }) => clip.kind === 'element')!;
    const second = addSound(other.timeline, picture.clip.id, [{ stream: 0 }]);
    if (!second.ok) throw new Error(second.reason);
    const tracks = second.timeline.audio.filter((track) =>
      track.clips.some((clip) => clip.kind === 'media'),
    );
    expect(tracks).toHaveLength(1);
    expect(tracks[0]!.id).toBe(trackOf(first.timeline));
    expect(tracks[0]!.clips).toHaveLength(2);
  });

  it('joins the link the video is in already', () => {
    const { timeline, id } = silent();
    const logo = placed(timeline, video('custom-2', 5000), 0);
    const logoId = added(timeline, logo.timeline)[0]!.clip.id;
    const linked = applyEdit(logo.timeline, { op: 'link', clips: [id, logoId] }, CONTEXT);
    if (!linked.ok) throw new Error(linked.reason);
    const result = addSound(linked.timeline, id, [{ stream: 0 }]);
    if (!result.ok) throw new Error(result.reason);
    const link = result.timeline.links.find((candidate) => candidate.clips.includes(id))!;
    expect(link.clips).toHaveLength(3);
    expect(link.clips).toContain(logoId);
  });

  it('is refused for a video that has its sound, a picture, another file, and no sound tracks', () => {
    const base = project();
    const withSound = placed(base, video('custom-1', 20_000, SOUNDS), 0);
    const picture = added(base, withSound.timeline).find(({ clip }) => clip.kind === 'element')!;
    const again = addSound(withSound.timeline, picture.clip.id);
    expect(again).toMatchObject({ ok: false });
    expect(!again.ok && again.reason).toMatch(/has its sound already/);

    const logo = placed(base, video('custom-2', 5000), 0);
    const logoId = added(base, logo.timeline)[0]!.clip.id;
    const onPicture = addSound(logo.timeline, logoId);
    expect(!onPicture.ok && onPicture.reason).toMatch(/no video/);

    const { timeline, id } = silent();
    const other = applyEdit(
      timeline,
      { op: 'addVideoSound', clip: id, asset: LOGO_ASSET, sounds: SOUNDS },
      CONTEXT,
    );
    expect(!other.ok && other.reason).toMatch(/does not show that file/);
    const none = addSound(timeline, id, []);
    expect(!none.ok && none.reason).toMatch(/no sound track/);
  });

  it('is refused when no audio track can be added for the sound, and tells those left out when some fit', () => {
    const { timeline, id } = silent();
    const crowded = structuredClone(timeline);
    while (crowded.audio.length < EDIT_LIMITS.audioTracks - 1) {
      crowded.audio.push(audioTrack(`pad-${crowded.audio.length}`, '', []));
    }
    const some = addSound(crowded, id);
    if (!some.ok) throw new Error(some.reason);
    expect(some.notes).toMatchObject({ soundClips: 1, skippedSounds: [1] });
    const full = structuredClone(crowded);
    full.audio.push(audioTrack('pad-last', '', []));
    const none = addSound(full, id);
    expect(!none.ok && none.reason).toMatch(/audio tracks/);
  });
});

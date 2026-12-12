import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import type { AssetRef } from '../src/asset-refs.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { BEATMAP_VIDEO_TRACK, beatmapVideoSpan } from '../src/edit/beatmap-video.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import type { FileItem } from '../src/edit/file-media.ts';
import type { ProjectMediaParams } from '../src/edit/project-media.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext } from '../src/edit/ops/timeline-edit.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { FACTS, facts } from './edit-fixtures.ts';

const FILE = 'f'.repeat(64);
const PARAMS: ProjectMediaParams = {
  cards: builtinSceneChoices(),
  rules: DEFAULT_TIMELINE_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};
const CONTEXT: EditContext = {
  facts: FACTS,
  frameMs: 20,
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  fallbackTheme: CLASSIC_THEME,
  fallbackSkin: DEFAULT_PLAYFIELD_SEED,
  mediaLengths: new Map(),
  resolvedRects: new Map(),
};

const VIDEO: AssetRef = { sha256: FILE, type: 'mp4', name: 'video.mp4' };

function project(play: Partial<(typeof FACTS)['play']> = {}): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: facts(play),
  });
}

function playClip(timeline: EditTimeline) {
  return timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === 'playfield')!;
}

describe('the span of the beatmap video', () => {
  // Default rules: two 5 s cards, so the play starts at video time 10,000, at beatmap time 1000.
  it('starts where the play maps the first frame, and lasts the file', () => {
    const timeline = project();
    expect(playClip(timeline).start).toBe(10_000);
    // The first frame at beatmap time 11,000: ten seconds into the play.
    expect(beatmapVideoSpan(timeline, { offsetMs: 11_000, lengthMs: 20_000 })).toEqual({
      start: 20_000,
      inPoint: 0,
      speed: 1,
      duration: 20_000,
    });
  });

  it('starts at the play and skips the part before it for a video that began earlier', () => {
    const timeline = project();
    expect(beatmapVideoSpan(timeline, { offsetMs: -1500, lengthMs: 30_000 })).toEqual({
      start: 10_000,
      inPoint: 2500,
      speed: 1,
      duration: 27_500,
    });
  });

  it('cuts the video to the end of the play', () => {
    const timeline = project();
    const play = playClip(timeline);
    const span = beatmapVideoSpan(timeline, { offsetMs: 1000, lengthMs: 600_000 })!;
    expect(span.start).toBe(10_000);
    expect(span.start + span.duration).toBe(clipEnd(play, timeline.clockRate));
  });

  it('maps the start through the clock rate and plays the file at that speed', () => {
    const timeline = project({ clockRate: 1.5, end: 91_000 });
    // Ten beatmap seconds into the play are 6.67 video seconds at DT; the 20 s file lasts 13.33 s.
    const span = beatmapVideoSpan(timeline, { offsetMs: 11_000, lengthMs: 20_000 })!;
    expect(span.start).toBeCloseTo(10_000 + 10_000 / 1.5, 6);
    expect(span.speed).toBe(1.5);
    expect(span.duration).toBeCloseTo(20_000 / 1.5, 6);
    // A video that began before the play: 3000 file ms are cut, which are 2000 video ms.
    const early = beatmapVideoSpan(timeline, { offsetMs: -2000, lengthMs: 60_000 })!;
    expect(early.inPoint).toBeCloseTo(3000, 6);
    expect(early.start).toBe(10_000);
    expect(early.duration).toBeCloseTo(57_000 / 1.5, 6);
  });

  it('plays at half speed under HT', () => {
    const timeline = project({ clockRate: 0.75, end: 91_000 });
    const span = beatmapVideoSpan(timeline, { offsetMs: 1000, lengthMs: 12_000 })!;
    expect(span.speed).toBe(0.75);
    expect(span.duration).toBeCloseTo(16_000, 6);
  });

  it('lasts through the failure effect of a failed play', () => {
    const timeline = project({ failTime: 30_000 });
    const fail = timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'fail')!;
    const span = beatmapVideoSpan(timeline, { offsetMs: 0, lengthMs: 600_000 })!;
    expect(span.start + span.duration).toBe(clipEnd(fail, 1));
  });

  it('is none for a video outside the play, or one that is too short to show', () => {
    const timeline = project();
    expect(beatmapVideoSpan(timeline, { offsetMs: 200_000, lengthMs: 10_000 })).toBeNull();
    expect(beatmapVideoSpan(timeline, { offsetMs: -20_000, lengthMs: 10_000 })).toBeNull();
    expect(beatmapVideoSpan(timeline, { offsetMs: 1000, lengthMs: 50 })).toBeNull();
  });

  it('is none for a time line without an enabled play', () => {
    const timeline = project();
    playClip(timeline).disabled = true;
    expect(beatmapVideoSpan(timeline, { offsetMs: 1000, lengthMs: 10_000 })).toBeNull();
  });
});

describe('placing the beatmap video', () => {
  const item = (duration = 20_000): Extract<FileItem, { kind: 'picture' | 'video' }> => ({
    kind: 'video',
    asset: VIDEO,
    inPoint: 0,
    duration,
    sounds: [],
    track: 'beatmapVideo',
  });

  function place(timeline: EditTimeline, at: number, which = item()) {
    const result = applyEdit(
      timeline,
      { op: 'placeMedia', item: which, at, track: null, params: PARAMS },
      CONTEXT,
    );
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return result;
  }

  it('puts the speed of the span on the clip', () => {
    const result = place(project(), 12_000, { ...item(), speed: 1.5 });
    const clip = result.timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'element');
    expect((clip as ElementClip).media.speed).toBe(1.5);
  });

  it('makes a track of its own right above the background, under the play', () => {
    const before = project();
    const result = place(before, 12_000);
    const names = result.timeline.video.map((track) => track.name);
    const at = result.timeline.video.findIndex((track) => track.beatmapVideo === true);
    expect(at).toBe(names.indexOf('Background') + 1);
    const track = result.timeline.video[at]!;
    expect(track.name).toBe(BEATMAP_VIDEO_TRACK);
    expect(result.timeline.video[at + 1]!.beatmapVideo).toBeUndefined();
    expect(track.clips).toHaveLength(1);
    const clip = track.clips[0] as ElementClip;
    expect(clip).toMatchObject({ kind: 'element', type: 'video', start: 12_000 });
    expect(clip.options).toMatchObject({ file: FILE });
    expect(clip.media).toEqual({ inPoint: 0, speed: 1 });
    // Nothing is in the sound: no audio clip came with it.
    expect(result.timeline.audio.flatMap((t) => t.clips)).toHaveLength(
      before.audio.flatMap((t) => t.clips).length,
    );
    // The play and the cards drew over it: it is under the playfield track.
    const playTrack = result.timeline.video.findIndex((t) =>
      t.clips.some((c) => c.kind === 'playfield'),
    );
    expect(at).toBeLessThan(playTrack);
  });

  it('puts a second clip on the same track when it is free, a new one above the background when not', () => {
    const first = place(project(), 12_000).timeline;
    const later = place(first, 40_000);
    const holders = later.timeline.video.filter((track) => track.beatmapVideo === true);
    expect(holders).toHaveLength(1);
    expect(holders[0]!.clips).toHaveLength(2);
    const overlapping = place(first, 15_000);
    const tracks = overlapping.timeline.video.filter((track) => track.beatmapVideo === true);
    expect(tracks).toHaveLength(2);
    const names = overlapping.timeline.video.map((track) => track.name);
    expect(overlapping.timeline.video.findIndex((track) => track.beatmapVideo === true)).toBe(
      names.indexOf('Background') + 1,
    );
  });

  it('is not the track the user’s own pictures are put on', () => {
    const first = place(project(), 12_000).timeline;
    const own = applyEdit(
      first,
      {
        op: 'placeMedia',
        item: { kind: 'video', asset: VIDEO, inPoint: 0, duration: 5000, sounds: [] },
        at: 60_000,
        track: null,
        params: PARAMS,
      },
      CONTEXT,
    );
    if (!own.ok) throw new Error(own.reason);
    const holder = own.timeline.video.find((track) => track.beatmapVideo === true)!;
    expect(holder.clips).toHaveLength(1);
  });

  it('is put back on the track when its clip was deleted from it', () => {
    const first = place(project(), 12_000).timeline;
    const track = first.video.find((t) => t.beatmapVideo === true)!;
    track.clips = [];
    const again = place(first, 12_000).timeline;
    expect(again.video.filter((t) => t.beatmapVideo === true)).toHaveLength(1);
    expect(again.video.find((t) => t.beatmapVideo === true)!.clips).toHaveLength(1);
  });

  it('goes at the bottom of a time line that has no background track', () => {
    const base = project();
    const gone = new Set(
      base.video.find((track) => track.id === 'background')!.clips.map((c) => c.id),
    );
    base.video = base.video.filter((track) => track.id !== 'background');
    base.links = base.links.filter((link) => !link.clips.some((id) => gone.has(id)));
    expect(place(base, 12_000).timeline.video[0]!.beatmapVideo).toBe(true);
  });

  it('is found by its flag: a renamed track is still the one, and a user track of that name is not', () => {
    const first = place(project(), 12_000).timeline;
    first.video.find((track) => track.beatmapVideo === true)!.name = 'My renamed track';
    const later = place(first, 40_000).timeline;
    const holders = later.video.filter((track) => track.beatmapVideo === true);
    expect(holders).toHaveLength(1);
    expect(holders[0]!.clips).toHaveLength(2);
    // An ordinary track the user called Beatmap video holds none and gets none.
    const plain = project();
    const named = plain.video.find((track) => track.id === 'cards')!;
    named.name = BEATMAP_VIDEO_TRACK;
    const placed = place(plain, 12_000).timeline;
    expect(placed.video.find((track) => track.id === 'cards')!.clips.length).toBe(
      named.clips.length,
    );
    expect(placed.video.filter((track) => track.beatmapVideo === true)).toHaveLength(1);
  });
});

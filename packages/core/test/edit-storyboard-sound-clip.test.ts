// The storyboard's sound clip as a clip of the time line: where Media puts it and how it is linked
// with the pictures, its check, its properties, its skin and how a trim or a split moves its time.
import { onePlay } from '../src/edit/plays.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { clipProperties, ownerOf } from '../src/edit/clip-properties.ts';
import { gameSoundSkinIds, skinEnvironmentsOf } from '../src/edit/clip-skins.ts';
import type {
  EditTimeline,
  StoryboardAudioClip,
  StoryboardClip,
} from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { EDIT_LIMITS } from '../src/edit/limits.ts';
import { storyboardAudioClip } from '../src/edit/media-clips.ts';
import { clipName } from '../src/edit/ops/draft.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { newPlayfieldSeed } from '../src/edit/playfield-look.ts';
import type { ProjectMediaParams } from '../src/edit/project-media.ts';
import { projectMediaAvailable, projectMediaUses } from '../src/edit/project-media.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import type { StoryboardSampleFact } from '../src/storyboard/parts.ts';
import { audioTrack, FACTS, facts, fail, timeline, videoTrack } from './edit-fixtures.ts';
import { CTX, clipOf, ok, problemOf, refused } from './edit-ops-fixtures.ts';

const PARAMS: ProjectMediaParams = {
  cards: builtinSceneChoices(),
  rules: DEFAULT_TIMELINE_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};

const sample = (layer = 'Background'): StoryboardSampleFact => ({
  time: 5000,
  path: 'a.wav',
  volume: 100,
  layer,
});

const withContents = (back: boolean, front: boolean, samples: StoryboardSampleFact[]): PlayFacts =>
  facts({}, { storyboard: { back, front, samples } });

function project(): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });
}

function place(value: EditTimeline, storyboard: PlayFacts, at = 10_000) {
  return ok(
    value,
    {
      op: 'placeMedia',
      item: { kind: 'project', item: 'storyboard' },
      at,
      track: null,
      params: PARAMS,
    },
    { ...CTX, facts: onePlay(storyboard) },
  );
}

const soundsOf = (value: EditTimeline): StoryboardAudioClip[] =>
  value.audio.flatMap((track) =>
    track.clips.filter((clip): clip is StoryboardAudioClip => clip.kind === 'storyboardAudio'),
  );
const picturesOf = (value: EditTimeline): StoryboardClip[] =>
  value.video.flatMap((track) =>
    track.clips.filter((clip): clip is StoryboardClip => clip.kind === 'storyboard'),
  );

function sound(id: string, start: number, duration: number, inPoint: number): StoryboardAudioClip {
  return { id, ...storyboardAudioClip(start, duration, inPoint, 'builtin:a') };
}

describe('placing a storyboard with samples from Media', () => {
  it('adds a sound clip on a track of its own, seeded from the pictures and linked with them', () => {
    const base = project();
    const placed = place(base, withContents(true, true, [sample()]));
    const value = placed.timeline;
    const [heard] = soundsOf(value);
    const pictures = picturesOf(value);
    expect(pictures).toHaveLength(2);
    expect(heard).toMatchObject({
      start: 10_000,
      duration: pictures[0]!.duration,
      inPoint: pictures[0]!.inPoint,
      gainDb: 0,
      volume: [],
      name: null,
    });
    const track = value.audio.find((entry) => entry.clips.includes(heard!))!;
    expect(track.name).toBe('Storyboard sounds');
    expect(track.clips).toHaveLength(1);
    expect(base.audio.some((entry) => entry.id === track.id)).toBe(false);
    // One link holds the three: a move, trim, split or delete takes them all.
    const added = value.links.filter((link) => !base.links.some((was) => was.id === link.id));
    expect(added).toHaveLength(1);
    expect(added[0]!.clips).toEqual([heard!.id, ...pictures.map((clip) => clip.id)].sort());
    expect(projectMediaUses(value, 'storyboard')).toBe(1);
  });

  it("takes the skin of the game sound heard where it is put, else the playfield's", () => {
    const base = project();
    const gameSound = base.audio
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'gameplayAudio')!;
    const chosen = ok(base, {
      op: 'setClipSkin',
      clips: [gameSound.id],
      skinId: 'builtin:chosen',
    }).timeline;
    const [heard] = soundsOf(place(chosen, withContents(true, false, [sample()])).timeline);
    expect(heard!.skinId).toBe('builtin:chosen');
    // Past the play no game sound is heard.
    const after = place(base, withContents(true, false, [sample()]), 200_000).timeline;
    expect(soundsOf(after)[0]!.skinId).toBe(newPlayfieldSeed(base, CTX.fallbackSkin).look.skinId);
  });

  it("starts at the pictures' beatmap time where that is not the play's start", () => {
    const base = project();
    const play = base.video.flatMap((track) => track.clips).find((c) => c.kind === 'playfield')!;
    const at = play.start + 8000;
    const split = ok(base, { op: 'split', clips: [play.id], at, alone: false }).timeline;
    const value = place(split, withContents(true, false, [sample()]), at).timeline;
    const [picture] = picturesOf(value);
    expect(picture!.inPoint).not.toBe(value.playExtent.start);
    expect(soundsOf(value)[0]!.inPoint).toBe(picture!.inPoint);
  });

  it('takes the skin of the game sound heard at the drop of two with different skins', () => {
    const base = project();
    const gameSound = base.audio
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'gameplayAudio')!;
    const at = gameSound.start + 8000;
    const split = ok(base, { op: 'split', clips: [gameSound.id], at, alone: true }).timeline;
    const [early, late] = split.audio
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'gameplayAudio');
    let value = ok(split, {
      op: 'setClipSkin',
      clips: [early!.id],
      skinId: 'builtin:early',
    }).timeline;
    value = ok(value, { op: 'setClipSkin', clips: [late!.id], skinId: 'builtin:late' }).timeline;
    const before = place(value, withContents(true, false, [sample()]), at - 1000).timeline;
    expect(soundsOf(before)[0]!.skinId).toBe('builtin:early');
    const after = place(value, withContents(true, false, [sample()]), at + 1000).timeline;
    expect(soundsOf(after)[0]!.skinId).toBe('builtin:late');
  });

  it('passes over the game sound of a muted track for its skin', () => {
    const base = project();
    const gameSound = base.audio
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'gameplayAudio')!;
    const value = ok(base, {
      op: 'setClipSkin',
      clips: [gameSound.id],
      skinId: 'builtin:chosen',
    }).timeline;
    value.audio.find((track) => track.clips.some((clip) => clip.id === gameSound.id))!.muted = true;
    const [heard] = soundsOf(place(value, withContents(true, false, [sample()])).timeline);
    expect(heard!.skinId).toBe(newPlayfieldSeed(base, CTX.fallbackSkin).look.skinId);
    expect(heard!.skinId).not.toBe('builtin:chosen');
  });

  it('leaves the sound clip out when there is no room for its track, and places the pictures', () => {
    const crowded = project();
    while (crowded.audio.length < EDIT_LIMITS.audioTracks) {
      crowded.audio.push(audioTrack(`full${crowded.audio.length}`, []));
    }
    // Every audio track is taken: the empty ones do not hold the storyboard's sounds' sort.
    const placed = place(crowded, withContents(true, true, [sample()]));
    expect(soundsOf(placed.timeline)).toEqual([]);
    expect(placed.timeline.audio).toHaveLength(EDIT_LIMITS.audioTracks);
    const pictures = picturesOf(placed.timeline);
    expect(pictures).toHaveLength(2);
    const added = placed.timeline.links.filter(
      (link) => !crowded.links.some((was) => was.id === link.id),
    );
    expect(added.map((link) => link.clips)).toEqual([pictures.map((clip) => clip.id).sort()]);
    // With nothing but sounds there is nothing to place.
    refused(
      crowded,
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'storyboard' },
        at: 10_000,
        track: null,
        params: PARAMS,
      },
      { ...CTX, facts: onePlay(withContents(false, false, [sample()])) },
    );
  });

  it('adds no sound clip without samples, nor for samples of the Fail layer alone', () => {
    expect(soundsOf(place(project(), withContents(true, false, [])).timeline)).toEqual([]);
    expect(
      soundsOf(place(project(), withContents(true, false, [sample('Fail')])).timeline),
    ).toEqual([]);
  });

  it('is available for a storyboard of samples alone, and places only the sound then', () => {
    expect(
      projectMediaAvailable('storyboard', onePlay(withContents(false, false, [sample()]))),
    ).toBe(true);
    expect(
      projectMediaAvailable('storyboard', onePlay(withContents(false, false, [sample('Fail')]))),
    ).toBe(false);
    const value = place(project(), withContents(false, false, [sample()])).timeline;
    expect(picturesOf(value)).toEqual([]);
    expect(soundsOf(value)).toHaveLength(1);
    expect(projectMediaUses(value, 'storyboard')).toBe(1);
  });

  it('moves, trims, splits and deletes with the pictures', () => {
    const value = place(project(), withContents(true, false, [sample()])).timeline;
    const [picture] = picturesOf(value);
    const [heard] = soundsOf(value);
    const moved = ok(value, {
      op: 'move',
      clips: [picture!.id],
      delta: 1000,
      alone: false,
    }).timeline;
    expect(clipOf(moved, heard!.id)!.start).toBe(11_000);
    const trimmed = ok(value, {
      op: 'trim',
      clips: [picture!.id],
      edge: 'start',
      to: 12_000,
      alone: false,
    }).timeline;
    expect(clipOf(trimmed, heard!.id)).toMatchObject({
      start: 12_000,
      inPoint: picture!.inPoint + 2000,
    });
    const split = ok(value, { op: 'split', clips: [picture!.id], at: 20_000, alone: false });
    expect(soundsOf(split.timeline)).toHaveLength(2);
    expect(soundsOf(split.timeline)[1]!.inPoint).toBe(picture!.inPoint + 10_000);
    const gone = ok(value, { op: 'delete', clips: [picture!.id], alone: false }).timeline;
    expect(soundsOf(gone)).toEqual([]);
  });
});

describe('the storyboard sound clip when the play is fitted again', () => {
  for (const [name, change] of [
    ['a later start of the play', { start: 5000 }],
    ['a new rate', { clockRate: 1.5 }],
    ['a later start and a new rate', { start: 5000, clockRate: 1.5 }],
  ] as const) {
    it(`keeps the time of the pictures it was placed with after ${name}`, () => {
      const value = place(project(), withContents(true, false, [sample()])).timeline;
      const fitted = fitTimelineToPlay(value, onePlay(facts(change)));
      const [picture] = picturesOf(fitted);
      const [heard] = soundsOf(fitted);
      const [was] = picturesOf(value);
      // The pictures moved, so the check below is not of clips the fit left alone.
      expect([picture!.start, picture!.duration, picture!.inPoint]).not.toEqual([
        was!.start,
        was!.duration,
        was!.inPoint,
      ]);
      expect([heard!.start, heard!.duration, heard!.inPoint]).toEqual([
        picture!.start,
        picture!.duration,
        picture!.inPoint,
      ]);
    });
  }
});

describe('the storyboard sound clip', () => {
  it('passes the checks, and fails them with a bad in-point, length or skin', () => {
    const check = (change: Partial<StoryboardAudioClip>) =>
      problemOf(timeline({ audio: [audioTrack('t', [{ ...sound('s', 0, 5000, 0), ...change }])] }));
    expect(check({})).toBeNull();
    expect(check({ inPoint: -2000 })).toBeNull();
    expect(check({ inPoint: Number.NaN })).not.toBeNull();
    expect(check({ duration: 0 })).not.toBeNull();
    expect(check({ skinId: '' })).not.toBeNull();
    expect(check({ stems: {} } as never)).not.toBeNull();
  });

  it('is a property owner of its own, with a name, a skin and a length but no stems', () => {
    const clip = sound('s', 0, 5000, 0);
    expect(ownerOf(clip)).toBe('storyboardAudio');
    expect(clipName(clip)).toBe('Storyboard sounds');
    const ids = clipProperties(BUILTIN_STYLES)
      .filter((property) => (property.owners as readonly string[]).includes('storyboardAudio'))
      .map((property) => property.id);
    expect(ids).toEqual(expect.arrayContaining(['gain', 'fadeIn', 'fadeOut', 'skin', 'length']));
    expect(ids.some((id) => id.startsWith('stem') || id === 'ignoreBeatmapHitsounds')).toBe(false);
  });

  it('counts its skin among the skins sounds are taken from, and takes another', () => {
    const value = timeline({ audio: [audioTrack('t', [sound('s', 0, 5000, 0)])] });
    expect(gameSoundSkinIds(value, 'horizontal')).toEqual(['builtin:a']);
    expect([...skinEnvironmentsOf(value, 'horizontal').sounds]).toEqual(['builtin:a']);
    const changed = ok(value, { op: 'setClipSkin', clips: ['s'], skinId: 'builtin:b' }).timeline;
    expect(clipOf(changed, 's')).toMatchObject({ skinId: 'builtin:b' });
  });

  it("is split and trimmed at the storyboard's time, at the play's rate", () => {
    const value = timeline({
      clockRate: 1.5,
      audio: [audioTrack('t', [sound('s', 0, 6000, 1000)])],
    });
    const split = ok(value, { op: 'split', clips: ['s'], at: 2000, alone: false }).timeline;
    expect(soundsOf(split).map((clip) => [clip.start, clip.duration, clip.inPoint])).toEqual([
      [0, 2000, 1000],
      [2000, 4000, 4000],
    ]);
    const trimmed = ok(value, {
      op: 'trim',
      clips: ['s'],
      edge: 'start',
      to: 1000,
      alone: false,
    }).timeline;
    expect(clipOf(trimmed, 's')).toMatchObject({ start: 1000, duration: 5000, inPoint: 2500 });
  });

  it('is split in a failure effect at the beatmap time the slowed clock had reached', () => {
    const value = timeline({
      video: [videoTrack('f', [fail('fx', 2000, 2000)])],
      audio: [audioTrack('t', [sound('s', 0, 8000, 0)])],
    });
    const split = ok(value, { op: 'split', clips: ['s'], at: 3000, alone: false }).timeline;
    expect(soundsOf(split)[1]!.inPoint).toBe(2750);
  });
});

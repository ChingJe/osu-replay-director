import { describe, expect, it } from 'vitest';
import type { EditTimeline, ElementClip, PlayfieldClip } from '../src/edit/edit-timeline.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { playOf } from '../src/edit/plays.ts';
import type { PlayNumber } from '../src/edit/plays.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { playfieldPlaceOf, savedElementClips } from '../src/edit/preset-tracks.ts';
import { partFailSounds } from '../src/edit/fail-sound-track.ts';
import { withoutPlayerNames } from '../src/edit/two-plays-names.ts';
import type { PlayNames } from '../src/edit/two-plays-names.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { checkLayoutPresetTracks } from '../src/layout-presets/check-layout-preset-tracks.ts';
import { firstProblem } from '../src/field-checks.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import type { FrameShape } from '../src/styles/reference-frame.ts';
import { clipEnd } from '../src/edit/clips.ts';
import { facts } from './edit-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const PLAYERS = ['Made Up', 'Invented'] as const;
const PASSED = facts({});
const SHORTER = facts({ start: 2500, end: 47_000 });
const FAILED = facts({ end: 30_000, failTime: 30_000 });
const LATE = facts({ start: 6000, end: 80_000 });

const save = (timeline: EditTimeline): LayoutPresetTracks =>
  withoutPlayerNames(layoutPresetTracksOf(timeline, 20), PLAYERS);

const contextOf = (first: PlayFacts, second: PlayFacts): EditContext => ({
  facts: twoPlays(first, second),
  frameMs: 20,
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep',
  keepsAspect: () => false,
  fallbackTheme: CLASSIC_THEME,
  fallbackSkin: DEFAULT_PLAYFIELD_SEED,
  mediaLengths: new Map(),
  resolvedRects: new Map(),
});

function edit(timeline: EditTimeline, change: TimelineEdit, context = contextOf(PASSED, PASSED)) {
  const result = applyEdit(timeline, change, context);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result.timeline;
}

const elementOf = (timeline: EditTimeline, type: string, play: PlayNumber = 1): ElementClip =>
  elementClipsOf(timeline).find((clip) => clip.type === type && playOf(clip) === play)!;
const fieldOf = (timeline: EditTimeline, play: PlayNumber): PlayfieldClip =>
  timeline.video
    .flatMap((track) => track.clips)
    .find((clip): clip is PlayfieldClip => clip.kind === 'playfield' && playOf(clip) === play)!;
const savedOf = (tracks: LayoutPresetTracks, type: string, play: PlayNumber = 1) =>
  savedElementClips(tracks).find(
    (clip) => clip.type === type && (clip.play ?? 1) === play,
  ) as LayoutPresetElementClip;

const KINDS = LOOK_IDS.flatMap((look) =>
  (['horizontal', 'vertical'] as const).map((shape): [typeof look, FrameShape] => [look, shape]),
);

describe('the tracks of two plays in a layout preset', () => {
  it.each(KINDS)('make the same video of other replays: %s, %s', (look, shape) => {
    const input = { look, shape };
    const saved = save(newVideo(PASSED, SHORTER, input));
    expect(
      firstProblem(() =>
        checkLayoutPresetTracks(saved, 'tracks', { looks: 'stored', assets: [] }, 2),
      ),
    ).toBeNull();
    for (const [first, second] of [
      [PASSED, SHORTER],
      [SHORTER, PASSED],
      [PASSED, FAILED],
      [FAILED, LATE],
    ] as const) {
      const made = newVideo(first, second, { ...input, tracks: saved });
      const fresh = newVideo(first, second, input);
      // The name of the song reads the play that opens the video in a new one.
      for (const clip of elementClipsOf(fresh)) if (clip.type === 'mapInfo') delete clip.play;
      expect(made).toEqual(fresh);
      const plain = newVideo(first, second, { look: look === 'arc' ? 'block' : 'arc', shape });
      const applied = applyLayoutPresetTracks(plain, saved, {
        appears: first.appears,
        two: { players: PLAYERS, appears: second.appears },
      });
      expect(applied).toMatchObject({ unplaced: 0, dropped: 0, added: 0, removed: 0 });
      expect(withoutPlayerNames(applied.timeline, PLAYERS)).toEqual(
        withoutPlayerNames({ ...fresh, video: withOpener(fresh, plain).video }, PLAYERS),
      );
    }
  });

  it('say nothing of who plays, and keep the name of a folder that a user gave', () => {
    const timeline = newVideo(PASSED, PASSED);
    timeline.groups[1]!.name = 'The rival';
    const text = JSON.stringify(save(timeline));
    for (const name of PLAYERS) expect(text).not.toContain(name);
    const tracks = save(timeline);
    expect(tracks.groups.map(({ name }) => name)).toEqual(['', 'The rival']);
    const made = newVideo(PASSED, PASSED, { tracks, players: ['Nobody', 'Someone'] });
    expect(made.groups.map(({ name }) => name)).toEqual(['Nobody', 'The rival']);
  });

  describe('with the track of a failure sound that holds something else now', () => {
    const LONG = [
      'Somebody With A Name Longer Than Any · HD',
      'Somebody Else · HD · 98.52%',
    ] as const;
    const FAILS = [
      ['the first', FAILED, PASSED, 1],
      ['the second', PASSED, FAILED, 2],
    ] as const;
    const soundOf = (timeline: EditTimeline) =>
      timeline.audio.find(({ id }) => id.startsWith('gameplay-audio-fail'));
    const emptied = (timeline: EditTimeline): EditTimeline => {
      soundOf(timeline)!.clips = [];
      return timeline;
    };
    /** A video whose failure sound is on a track of its own, under the other play. */
    const failing = (
      first: PlayFacts,
      second: PlayFacts,
      players: PlayNames,
      tracks?: LayoutPresetTracks,
    ) => {
      const made = newVideo(first, second, { players, ...(tracks && { tracks }) });
      partFailSounds(made, players);
      return made;
    };
    const fromOf = (timeline: EditTimeline, players: PlayNames) =>
      withoutPlayerNames(layoutPresetTracksOf(timeline, 20), players);

    it.each(FAILS)(
      'keep no name of %s, and take that of who plays',
      (_which, first, second, play) => {
        for (const players of [PLAYERS, LONG]) {
          const made = emptied(failing(first, second, players));
          const saved = fromOf(made, players);
          const text = JSON.stringify(saved);
          for (const name of ['Made Up', 'Invented', 'Somebody']) expect(text).not.toContain(name);
          const there = newVideo(PASSED, PASSED, { tracks: saved, players: ['Nobody', 'Someone'] });
          expect(soundOf(there)!.name).toBe(`Fail sound · ${['Nobody', 'Someone'][play - 1]!}`);
          const applied = applyLayoutPresetTracks(newVideo(PASSED, PASSED, { players }), saved, {
            appears: {},
            two: { players, appears: {} },
          });
          expect(soundOf(applied.timeline)!.name).toBe(soundOf(made)!.name);
        }
      },
    );

    it('keep no name beside the same track of a video laid out by such a layout preset', () => {
      const saved = fromOf(emptied(failing(FAILED, PASSED, PLAYERS)), PLAYERS);
      const again = failing(FAILED, PASSED, PLAYERS, saved);
      const sounds = again.audio.filter(({ id }) => id.startsWith('gameplay-audio-fail'));
      expect(sounds.map(({ name }) => name)).toEqual(Array(2).fill('Fail sound · Made Up'));
      for (const track of sounds) track.clips = [];
      const text = JSON.stringify(fromOf(again, PLAYERS));
      for (const name of PLAYERS) expect(text).not.toContain(name);
    });

    it('keep no name in a layout preset of a video laid out by one that was laid out so', () => {
      let saved: LayoutPresetTracks | undefined;
      for (const ids of [['-fail'], ['-fail', '-fail-2'], ['-fail', '-fail-2', '-fail-2-2']]) {
        const made = failing(FAILED, PASSED, PLAYERS, saved);
        const sounds = made.audio.filter(({ id }) => id.startsWith('gameplay-audio-fail'));
        const found = sounds.map(({ id }) => id.slice('gameplay-audio'.length));
        expect(found.toSorted()).toEqual(ids);
        for (const track of sounds) track.clips = [];
        saved = fromOf(made, PLAYERS);
        for (const name of PLAYERS) expect(JSON.stringify(saved), ids.at(-1)).not.toContain(name);
      }
    });

    it('keep the name that a user gave the track', () => {
      for (const name of ['', 'Fail sound', 'Boo, Made Up']) {
        const made = emptied(failing(FAILED, PASSED, PLAYERS));
        soundOf(made)!.name = name;
        const there = newVideo(PASSED, PASSED, {
          tracks: save(made),
          players: ['Nobody', 'Someone'],
        });
        expect(soundOf(there)!.name).toBe(name);
      }
    });
  });
});

/** `fresh` with the clip of the song's name reading the play that it does in `plain`. */
function withOpener(fresh: EditTimeline, plain: EditTimeline): EditTimeline {
  const play = elementOf(plain, 'mapInfo', 2)?.play;
  for (const clip of elementClipsOf(fresh)) {
    if (clip.type === 'mapInfo' && play !== undefined) clip.play = play;
  }
  return fresh;
}

describe('where a clip of two plays is anchored', () => {
  const timeline = (): EditTimeline => newVideo(PASSED, SHORTER);
  const timed = (type: string, play: PlayNumber, start: number, end: number) => {
    const video = timeline();
    Object.assign(elementOf(video, type, play), { start, duration: end - start });
    return savedOf(save(video), type, play).timing;
  };
  const own = { start: 1500, end: 46_000 };

  it('is the two together for what lasts as long as the video', () => {
    for (const play of [1, 2] as const) {
      expect(savedOf(save(timeline()), 'accuracy', play).timing).toEqual({
        start: { to: 'gameplayStart', offset: 0 },
        end: { to: 'playEnd', offset: 0 },
      });
    }
  });

  it('is its own play for what starts or ends with that alone', () => {
    expect(timed('accuracy', 2, own.start, own.end)).toEqual({
      start: { to: 'gameplayStart', play: 2, offset: 0 },
      end: { to: 'playEnd', play: 2, offset: 0 },
    });
    expect(timed('accuracy', 1, own.start, own.end)).toEqual({
      start: { to: 'gameplayStart', offset: own.start },
      end: { duration: own.end - own.start },
    });
    expect(timed('comparison', 1, own.start, own.end)).toEqual({
      start: { to: 'gameplayStart', offset: own.start },
      end: { duration: own.end - own.start },
    });
  });

  it('is the end of its play for what comes while the other goes on', () => {
    expect(timed('accuracy', 2, own.end + 1000, own.end + 4000).start).toEqual({
      to: 'gameplayEnd',
      play: 2,
      offset: 1000,
    });
  });

  it('follows each play in a video of other replays', () => {
    const video = timeline();
    Object.assign(elementOf(video, 'accuracy', 2), {
      start: own.start,
      duration: own.end - own.start,
    });
    const made = newVideo(LATE, FAILED, { tracks: save(video) });
    const field = fieldOf(made, 2);
    const clip = elementOf(made, 'accuracy', 2);
    expect(clip.start).toBe(field.start);
    expect(clipEnd(clip, 1)).toBe(clipEnd(field, 1));
    const other = elementOf(made, 'accuracy', 1);
    expect([other.start, clipEnd(other, 1)]).toEqual([0, clipEnd(fieldOf(made, 1), 1)]);
  });

  it('is level with the other play where its own has not begun', () => {
    const video = timeline();
    const clip = elementOf(video, 'accuracy', 2);
    clip.start += 400;
    clip.duration -= 400;
    clip.replay!.inPoint += 400;
    expect(savedOf(save(video), 'accuracy', 2).replay).toEqual({ offset: 0 });
  });

  it('keeps two halves of a clip side by side on plays of other lengths', () => {
    const cut = edit(
      timeline(),
      { op: 'split', at: 20_000, clips: [elementOf(timeline(), 'accuracy', 2).id], alone: true },
      contextOf(PASSED, SHORTER),
    );
    const made = newVideo(SHORTER, LATE, { tracks: save(cut) });
    const halves = elementClipsOf(made).filter(
      (clip) => clip.type === 'accuracy' && playOf(clip) === 2,
    );
    expect(halves).toHaveLength(2);
    expect(halves[1]!.start).toBe(clipEnd(halves[0]!, 1));
    expect(halves[1]!.replay!.inPoint - halves[0]!.replay!.inPoint).toBe(halves[0]!.duration);
  });
});

describe('a layout preset and the sides of two plays', () => {
  const swapped = (timeline: EditTimeline) => edit(timeline, { op: 'swapSides' });
  const own = (): EditTimeline => {
    const video = newVideo(PASSED, PASSED);
    const rect = { x: 40, y: 700, width: 300, height: 90 };
    Object.assign(elementOf(video, 'accuracy', 1).transform, { rect });
    Object.assign(elementOf(video, 'accuracy', 2), { styleId: 'builtin:accuracy.block-pair' });
    return video;
  };
  const apply = (timeline: EditTimeline, tracks: LayoutPresetTracks): EditTimeline =>
    applyLayoutPresetTracks(timeline, tracks, {
      appears: {},
      two: { players: PLAYERS, appears: {} },
    }).timeline;

  it('changes nothing of the project it was saved from, whichever side each play is on', () => {
    for (const video of [own(), swapped(own())]) {
      expect(apply(video, save(video))).toEqual(video);
    }
  });

  it('gives each play the place of its side and the look that was of it', () => {
    expect(apply(swapped(newVideo(PASSED, PASSED)), save(own()))).toEqual(swapped(own()));
    expect(apply(newVideo(PASSED, PASSED), save(swapped(own())))).toEqual(own());
    expect(apply(own(), save(swapped(own())))).toEqual(own());
  });

  it('puts the first play on the left of a new video', () => {
    const made = newVideo(PASSED, PASSED, { tracks: save(swapped(own())) });
    expect(made).toEqual(own());
  });
});

describe('a failure effect', () => {
  const failing = () => newVideo(PASSED, FAILED);
  const moved = (): EditTimeline => {
    const video = newVideo(PASSED, PASSED);
    fieldOf(video, 2).transform.rect = { x: 900, y: 300, width: 400, height: 300 };
    return video;
  };
  const fail = (timeline: EditTimeline) =>
    timeline.video.flatMap((track) => track.clips).find((clip) => clip.kind === 'fail')!;
  const context = { appears: {}, two: { players: PLAYERS, appears: {} } };

  it('goes with its playfield where it stood at its place', () => {
    const { timeline } = applyLayoutPresetTracks(failing(), save(moved()), context);
    expect(fail(timeline).transform).toEqual(fieldOf(moved(), 2).transform);
  });

  it('stays where the user put it', () => {
    const video = failing();
    const { transform } = fail(video);
    transform.rect = { x: 0, y: 0, width: 100, height: 100 };
    const kept = structuredClone(transform);
    const { timeline } = applyLayoutPresetTracks(video, save(moved()), context);
    expect(fail(timeline).transform).toEqual(kept);
  });
});

describe('the clips of one play', () => {
  /** A video with an accuracy of each play on the track of the first, one after the other. */
  const sharing = (): EditTimeline => {
    const video = newVideo(PASSED, PASSED);
    const own = elementOf(video, 'accuracy', 1);
    const other = structuredClone(elementOf(video, 'accuracy', 2));
    const half = own.duration / 2;
    own.duration = half;
    const track = video.video.find(({ id }) => id === 'accuracy-1')!;
    (track.clips as ElementClip[]).push({ ...other, id: 'late', start: half, duration: half });
    return video;
  };

  it('stay as they are where the layout preset has the other play alone', () => {
    const { timeline } = applyLayoutPresetTracks(
      sharing(),
      save(newVideo(PASSED, PASSED, { look: 'block' })),
      { appears: {}, two: { players: PLAYERS, appears: {} } },
    );
    const clips = timeline.video.find(({ id }) => id === 'accuracy-1')!.clips as ElementClip[];
    expect(clips[0]!.styleId).toContain('block');
    expect(clips[1]).toEqual(sharing().video.find(({ id }) => id === 'accuracy-1')!.clips[1]);
  });

  it('take what is of both plays whichever of them it reads', () => {
    for (const [first, second] of [
      [PASSED, LATE],
      [LATE, PASSED],
    ] as const) {
      const { timeline } = applyLayoutPresetTracks(
        newVideo(first, second),
        save(newVideo(second, first, { look: 'block' })),
        { appears: {}, two: { players: PLAYERS, appears: {} } },
      );
      const song = elementClipsOf(timeline).find(({ type }) => type === 'mapInfo')!;
      expect(song.styleId).toContain('block');
    }
  });

  it('are saved with the place of their own playfield from a track that has both', () => {
    const video = newVideo(PASSED, PASSED);
    const [one, two] = [fieldOf(video, 1), fieldOf(video, 2)];
    const track = video.video.find(({ id }) => id === 'playfield')!;
    track.clips = [two, { ...one, start: clipEnd(two, 1) }];
    video.video = video.video.filter(({ id }) => id !== 'playfield-of-2');
    const saved = save(video);
    expect(playfieldPlaceOf(saved, 1)!.transform).toEqual(one.transform);
    expect(playfieldPlaceOf(saved, 2)!.transform).toEqual(two.transform);
  });

  it('are laid where their own play shows what is seen at times', () => {
    const video = newVideo(PASSED, PASSED);
    const like = elementOf(video, 'accuracy', 2);
    const skip = {
      ...structuredClone(like),
      id: 'skip-clip',
      type: 'skip',
      styleId: 'builtin:skip.skin',
    };
    video.video.push({
      ...structuredClone(video.video.at(-1)!),
      id: 'skip-2',
      name: 'Skip',
      group: null,
      clips: [skip as ElementClip],
      transitions: [],
    });
    const tracks = save(video);
    const appears = { skip: [{ start: 4000, end: 9000 }] };
    const spans = (timeline: EditTimeline) =>
      elementClipsOf(timeline)
        .filter(({ type }) => type === 'skip')
        .map((clip) => [playOf(clip), clip.replay!.inPoint, clip.duration]);
    const { timeline } = applyLayoutPresetTracks(newVideo(PASSED, PASSED), tracks, {
      appears: {},
      two: { players: PLAYERS, appears },
    });
    expect(spans(timeline)).toEqual([[2, 4000, 5000]]);
  });

  it('take the skin of their own playfield, whichever play starts first', () => {
    for (const [first, second] of [
      [PASSED, LATE],
      [LATE, PASSED],
    ] as const) {
      const made = newVideo(first, second);
      for (const play of [1, 2] as const) {
        Object.assign(elementOf(made, 'accuracy', play), {
          styleId: 'builtin:accuracy.skin',
          skinId: 'imported:old',
          ignoreBeatmapSkin: false,
        });
      }
      const target = newVideo(first, second);
      for (const play of [1, 2] as const) fieldOf(target, play).look.skinId = `imported:${play}`;
      const { timeline } = applyLayoutPresetTracks(target, save(made), {
        appears: {},
        two: { players: PLAYERS, appears: {} },
      });
      const skins = ([1, 2] as const).map((play) => elementOf(timeline, 'accuracy', play).skinId);
      expect(skins).toEqual(['imported:1', 'imported:2']);
    }
  });

  it('never take the look of the other on a track that has both', () => {
    const both = (styleOfSecond: string): EditTimeline => {
      const video = newVideo(PASSED, PASSED);
      const track = video.video.find(({ id }) => id === 'accuracy-1')!;
      const first = track.clips[0] as ElementClip;
      const half = first.duration / 2;
      first.duration = half;
      (track.clips as ElementClip[]).push({
        ...structuredClone(first),
        id: 'second-half',
        play: 2,
        start: half,
        styleId: styleOfSecond,
      });
      return video;
    };
    const target = both('builtin:accuracy.arc-pair');
    const clips = target.video.find(({ id }) => id === 'accuracy-1')!.clips as ElementClip[];
    // The second play now starts where the first one is in the layout preset.
    clips[0]!.duration /= 2;
    clips[1]!.start = clips[0]!.duration;
    const { timeline } = applyLayoutPresetTracks(
      target,
      save(both('builtin:accuracy.block-pair')),
      {
        appears: {},
        two: { players: PLAYERS, appears: {} },
      },
    );
    const after = timeline.video.find(({ id }) => id === 'accuracy-1')!.clips as ElementClip[];
    expect(after.map(({ styleId }) => styleId)).toEqual([
      'builtin:accuracy.arc-pair',
      'builtin:accuracy.block-pair',
    ]);
  });
});

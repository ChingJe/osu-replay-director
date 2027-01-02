// The storyboard clips a new project gets: when the setting is on and the beatmap has a storyboard,
// the part behind the objects on its own track and the part in front of them right above the play,
// from where the play starts; the studio and an export job without a saved project make them with
// the same function.
import { builtinSceneLooks, parseBeatmap, processBeatmap } from '@ord/core';
import {
  buildEditTimeline,
  DEFAULT_TIMELINE_RULES,
  playfieldClipsOf,
  onePlay,
} from '@ord/core/edit';
import type { EditTimeline, StoryboardAudioClip, StoryboardClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../../core/src/style-packs/scene-styles.ts';
import { CTX } from '../../core/test/edit-ops-fixtures.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo, twoPlays } from '../../core/test/two-plays-fixtures.ts';
import { timelineWithStoryboard } from '../src/project/new-project-media.ts';
import { clipName } from '../src/studio/timeline/labels.ts';
import type { StoryboardStart } from '../src/project/new-project-media.ts';
import { exportPlayFacts } from '../src/export/export-play.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import type { PlayData } from '../src/playback/load.ts';

const FACTS = facts({}, { storyboard: { back: true, front: false, samples: [] } });
const WITH_FRONT = facts({}, { storyboard: { back: true, front: true, samples: [] } });
const HAS_STORYBOARD = {
  storyboard: { contents: { back: true, front: true, samples: [] } },
} as unknown as Pick<PlayData, 'storyboard'>;

function newTimeline(): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });
}

function start(extra: Partial<StoryboardStart> = {}): StoryboardStart {
  return {
    project: { timeline: newTimeline(), scenes: builtinSceneLooks() },
    prefs: DEFAULT_PREFS as Prefs,
    rulesBase: DEFAULT_TIMELINE_RULES,
    context: { ...CTX, facts: onePlay(FACTS) },
    ...extra,
  };
}

const storyboardsOf = (timeline: EditTimeline): StoryboardClip[] =>
  timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is StoryboardClip => clip.kind === 'storyboard'),
  );

describe('the storyboard of a new project', () => {
  it('is put in from where the play starts, with the dim of the background under it', () => {
    const timeline = structuredClone(newTimeline());
    const at = playfieldClipsOf(timeline)[0]!.start;
    // A dim of its own on the background seen there, so it is not the default the clip may take.
    const ground = timeline.video
      .flatMap((track) => track.clips)
      .find((c) => c.kind === 'background' && c.start <= at && at < c.start + c.duration);
    expect(ground).toBeDefined();
    (ground as { dim: number }).dim = 0.33;
    const given = start({ project: { timeline, scenes: builtinSceneLooks() } });
    const placed = timelineWithStoryboard(given);
    expect(placed).not.toBeNull();
    const [clip] = storyboardsOf(placed!.timeline);
    expect(clip).toMatchObject({ start: at, inPoint: FACTS.play.start, dim: 0.33 });
  });

  it('is left out when the setting is off or the beatmap has none', () => {
    const off = {
      ...DEFAULT_PREFS,
      playback: { ...DEFAULT_PREFS.playback, beatmapStoryboard: false },
    } as Prefs;
    expect(timelineWithStoryboard(start({ prefs: off }))).toBeNull();
    expect(
      timelineWithStoryboard(start({ context: { ...CTX, facts: onePlay(facts({})) } })),
    ).toBeNull();
  });

  it('is put in a command line job’s new project, whose facts come from the loaded play', () => {
    const parsed = parseBeatmap(
      osuFile({ timingPoints: ['0,500,4,1,0,70,1,0'], hitObjects: ['100,100,9000,1,0,0:0:0:0:'] }),
      'stable',
    );
    const played = {
      extent: FACTS.play,
      play: {
        data: {
          parsed,
          beatmap: processBeatmap(parsed, { mods: [] }),
          manifest: {},
          ...HAS_STORYBOARD,
        },
        frames: [],
        startTime: FACTS.play.start,
      },
    } as unknown as Parameters<typeof exportPlayFacts>[0];
    const facts = exportPlayFacts(played);
    expect(facts.storyboard).toEqual({ back: true, front: true, samples: [] });
    const placed = timelineWithStoryboard(start({ context: { ...CTX, facts: onePlay(facts) } }));
    expect(storyboardsOf(placed!.timeline).map((clip) => clip.part ?? 'back')).toEqual([
      'back',
      'front',
    ]);
  });

  it('puts the front part in with the back one, right above the play and linked to it', () => {
    const base = newTimeline();
    const placed = timelineWithStoryboard(
      start({ context: { ...CTX, facts: onePlay(WITH_FRONT) } }),
    );
    const value = placed!.timeline;
    const [back, front] = storyboardsOf(value);
    expect(back!.part).toBeUndefined();
    expect(front).toMatchObject({ part: 'front', start: back!.start, inPoint: back!.inPoint });
    const play = value.video.findLastIndex((track) =>
      track.clips.some((clip) => clip.kind === 'playfield'),
    );
    expect(value.video[play + 1]!.clips).toContainEqual(front);
    const added = value.links.filter((link) => !base.links.some((was) => was.id === link.id));
    expect(added.map((link) => link.clips)).toEqual([[back!.id, front!.id].sort()]);
    expect([clipName(back!), clipName(front!)]).toEqual(['Storyboard', 'Storyboard (front)']);
  });

  it('starts with the first of two plays', () => {
    const late = { ...FACTS, play: { ...FACTS.play, start: FACTS.play.start + 2000 } };
    const both = twoPlays(late, FACTS);
    const timeline = newVideo(late, FACTS);
    const placed = timelineWithStoryboard(
      start({
        project: { timeline, scenes: builtinSceneLooks() },
        context: { ...CTX, facts: both },
      }),
    );
    expect(storyboardsOf(placed!.timeline)[0]).toMatchObject({
      start: 0,
      inPoint: FACTS.play.start,
    });
  });

  it('leaves the project as before for a storyboard without a front part', () => {
    const placed = timelineWithStoryboard(start());
    expect(storyboardsOf(placed!.timeline)).toHaveLength(1);
    expect(placed!.timeline.links).toEqual(newTimeline().links);
  });

  it('puts a sound clip of the samples in, linked with the pictures, in a job’s project too', () => {
    const samples = [{ time: 5000, path: 'boom.wav', volume: 80, layer: 'Background' }];
    const parsed = parseBeatmap(
      osuFile({ timingPoints: ['0,500,4,1,0,70,1,0'], hitObjects: ['100,100,9000,1,0,0:0:0:0:'] }),
      'stable',
    );
    const played = {
      extent: FACTS.play,
      play: {
        data: {
          parsed,
          beatmap: processBeatmap(parsed, { mods: [] }),
          manifest: {},
          storyboard: { contents: { back: true, front: false, samples } },
        },
        frames: [],
        startTime: FACTS.play.start,
      },
    } as unknown as Parameters<typeof exportPlayFacts>[0];
    const jobFacts = exportPlayFacts(played);
    expect(jobFacts.storyboard?.samples).toEqual(samples);
    const base = newTimeline();
    for (const given of [
      jobFacts,
      facts({}, { storyboard: { back: true, front: false, samples } }),
    ]) {
      const value = timelineWithStoryboard(
        start({ context: { ...CTX, facts: onePlay(given) } }),
      )!.timeline;
      const [picture] = storyboardsOf(value);
      const sounds = value.audio.flatMap((track) =>
        track.clips.filter((clip): clip is StoryboardAudioClip => clip.kind === 'storyboardAudio'),
      );
      expect(sounds).toHaveLength(1);
      expect(sounds[0]).toMatchObject({
        start: picture!.start,
        duration: picture!.duration,
        inPoint: picture!.inPoint,
      });
      expect(clipName(sounds[0]!)).toBe('Storyboard sounds');
      const added = value.links.filter((link) => !base.links.some((was) => was.id === link.id));
      expect(added.map((link) => link.clips)).toEqual([[picture!.id, sounds[0]!.id].sort()]);
    }
  });
});

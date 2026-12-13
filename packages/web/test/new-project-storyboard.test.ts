// The storyboard clip a new project gets: when the setting is on and the beatmap has a storyboard,
// put on its own track from where the play starts; the studio and an export job without a saved
// project make it with the same function.
import { builtinSceneLooks, parseBeatmap, processBeatmap } from '@ord/core';
import { buildEditTimeline, DEFAULT_TIMELINE_RULES, playfieldClipsOf } from '@ord/core/edit';
import type { EditTimeline, StoryboardClip } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../../core/src/style-packs/scene-styles.ts';
import { CTX } from '../../core/test/edit-ops-fixtures.ts';
import { facts } from '../../core/test/edit-fixtures.ts';
import { timelineWithStoryboard } from '../src/project/new-project-media.ts';
import type { StoryboardStart } from '../src/project/new-project-media.ts';
import { exportPlayFacts } from '../src/export/export-play.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { osuFile } from '../../../test-support/osu-file.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import type { PlayData } from '../src/playback/load.ts';

const FACTS = facts({}, { hasStoryboard: true });
const HAS_STORYBOARD = { storyboard: {} } as Pick<PlayData, 'storyboard'>;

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
    data: HAS_STORYBOARD,
    prefs: DEFAULT_PREFS as Prefs,
    rulesBase: DEFAULT_TIMELINE_RULES,
    context: { ...CTX, facts: FACTS },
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
    expect(timelineWithStoryboard(start({ data: { storyboard: null } }))).toBeNull();
  });

  it('is put in a command line job’s new project, whose facts come from the loaded play', () => {
    const parsed = parseBeatmap(
      osuFile({ timingPoints: ['0,500,4,1,0,70,1,0'], hitObjects: ['100,100,9000,1,0,0:0:0:0:'] }),
    );
    const played = {
      extent: FACTS.play,
      play: {
        data: { parsed, beatmap: processBeatmap(parsed, { mods: [] }), ...HAS_STORYBOARD },
        startTime: FACTS.play.start,
      },
    } as unknown as Parameters<typeof exportPlayFacts>[0];
    const facts = exportPlayFacts(played);
    expect(facts.hasStoryboard).toBe(true);
    const placed = timelineWithStoryboard(start({ context: { ...CTX, facts } }));
    expect(storyboardsOf(placed!.timeline)).toHaveLength(1);
  });
});

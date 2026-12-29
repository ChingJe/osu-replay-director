/** The song's own media put on the time line of two plays: as long as both together. */
import { describe, expect, it } from 'vitest';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { beatmapVideoSpan } from '../src/edit/beatmap-video.ts';
import { DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { clipEnd, clipPlaces } from '../src/edit/clips.ts';
import type { AudioClip, VideoClip } from '../src/edit/edit-timeline.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import type { ProjectMedia } from '../src/edit/project-media.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { facts } from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const { effectMs } = DEFAULT_TIMELINE_RULES.failure;
const STORYBOARD = { storyboard: { back: true, front: true, samples: [] } };
const PASSED = facts({}, STORYBOARD);
const FAILED = facts({ end: 40_000, failTime: 40_000 }, STORYBOARD);
const FAILED_LATE = facts({ end: 60_800, failTime: 60_800 }, STORYBOARD);

function placed(first: PlayFacts, second: PlayFacts, item: ProjectMedia, at = 0) {
  const timeline = newVideo(first, second);
  const result = applyEdit(
    timeline,
    {
      op: 'placeMedia',
      item: { kind: 'project', item },
      at,
      track: null,
      params: {
        rules: DEFAULT_TIMELINE_RULES,
        cards: builtinSceneChoices(),
        gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
      },
    },
    { ...CTX, facts: twoPlays(first, second) },
  );
  if (!result.ok) throw new Error(result.reason);
  const clips = [...result.timeline.video, ...result.timeline.audio].flatMap(
    (track): (VideoClip | AudioClip)[] => track.clips,
  );
  return {
    timeline: result.timeline,
    clips: clips.filter(({ id }) => result.select!.includes(id)),
  };
}

const span = (clip: VideoClip | AudioClip): [number, number] => [clip.start, clipEnd(clip, 1)];

describe('the media of the song in a video of two plays', () => {
  it('take the failure effect of the other play for no end of a play that passes', () => {
    const until = facts({ end: 40_000 });
    const cut = applyEdit(
      newVideo(FAILED, until),
      { op: 'split', clips: ['playfield-1'], at: 20_000, alone: true },
      { ...CTX, facts: twoPlays(FAILED, until) },
    );
    if (!cut.ok) throw new Error(cut.reason);
    const { start, duration } = beatmapVideoSpan(cut.timeline, { offsetMs: 0, lengthMs: 90_000 })!;
    expect(start + duration).toBe(clipEnd(clipPlaces(cut.timeline).get('playfield-2')!.clip, 1));
  });

  it.each([
    ['the first fails', FAILED, PASSED, 60_000],
    ['the second fails', PASSED, FAILED, 60_000],
    ['the second fails just before the first ends', PASSED, FAILED_LATE, 59_800 + effectMs],
  ])('lie under both plays when %s', (_, first, second, end) => {
    const { timeline, clips } = placed(first, second, 'storyboard');
    expect(clips.map(span)).toEqual([
      [0, end],
      [0, end],
    ]);
    const front = timeline.video.findIndex((track) =>
      track.clips.some((clip) => clip.kind === 'storyboard' && clip.part === 'front'),
    );
    const upper = timeline.video.findLastIndex((track) =>
      track.clips.some(({ kind }) => kind === 'playfield'),
    );
    expect(front).toBe(upper + 1);
    expect(timeline.video[front]!.group).toBeNull();
    expect(placed(first, second, 'background', 70_000).clips.map(span)).toEqual([
      [70_000, 70_000 + end],
    ]);
    const video = { offsetMs: 1000, lengthMs: 600_000 };
    expect(beatmapVideoSpan(newVideo(first, second), video)).toMatchObject({
      start: 0,
      duration: end,
    });
  });

  it('are at the moment of the play that starts first', () => {
    const late = facts({ start: 3000 }, STORYBOARD);
    const { clips } = placed(late, PASSED, 'storyboard');
    expect(clips[0]).toMatchObject({ start: 0, inPoint: 1000, duration: 60_000 });
    const video = { offsetMs: 1000, lengthMs: 600_000 };
    expect(beatmapVideoSpan(newVideo(late, PASSED), video)).toMatchObject({
      start: 0,
      inPoint: 0,
      duration: 60_000,
    });
  });

  it('have the song to the end of the longer play', () => {
    expect(placed(FAILED, PASSED, 'gameplayAudio', 70_000).clips.map(span)).toEqual([
      [70_000, 130_000],
    ]);
  });
});

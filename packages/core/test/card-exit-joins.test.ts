/** In a new project a card is out while most of the picture is still the card's. */
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline, SceneClip, VideoTrack } from '../src/edit/edit-timeline.ts';
import { ease, fadeBlack, fraction } from '../src/edit/plan/window-math.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { trackTransitions } from '../src/edit/transition-windows.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { FACTS } from './edit-fixtures.ts';

/** How long before its end a card of each kind is out, ms. */
const EARLY = { beatmapCard: 300, results: 600 } as const;
/** The most the join may have taken of the picture by then: it has begun, and not by a third. */
const MOST_TAKEN = 1 / 3;

/** How much of the picture the join at the end of `clip` has taken `time` ms into the video, 0–1. */
function taken(timeline: EditTimeline, track: VideoTrack, clip: SceneClip, time: number): number {
  const windows = trackTransitions(track, timeline.clockRate, 1000 / 60, timeline);
  const window = windows.find(
    (entry) => entry.transition.at.edge !== 'start' && entry.left?.id === clip.id,
  );
  expect(window, `a join at the end of ${clip.scene}`).toBeDefined();
  const u = fraction(time - window!.start, window!.end - window!.start);
  const { kind, at } = window!.transition;
  return kind === 'dipToBlack' && at.edge === 'join' ? Math.abs(fadeBlack(u)) : ease(u);
}

describe.each(BUILTIN_LAYOUT_PRESETS.map((preset) => [preset.id, preset] as const))(
  'a new project of %s',
  (_, preset) => {
    const shape = preset.shape ?? 'horizontal';
    const scenes = preset.parts.scenes!;
    const cards = {
      playerCard: scenes.playerCard[0]!,
      beatmapCard: scenes.beatmapCard[0]!,
      results: scenes.results[0]!,
    };
    const timeline = buildEditTimeline({
      rules: DEFAULT_TIMELINE_RULES,
      cards,
      tracks: preset.parts.tracks!,
      facts: FACTS,
      shape,
    });
    const leaving = timeline.video.flatMap((track) =>
      track.clips.flatMap((clip) =>
        clip.kind === 'scene' && clip.scene !== 'playerCard' ? [{ track, clip }] : [],
      ),
    );

    it('has both cards that are out early', () => {
      expect(leaving.map(({ clip }) => clip.scene).sort()).toEqual(['beatmapCard', 'results']);
    });

    it.each(['beatmapCard', 'results'] satisfies SceneKind[])(
      'has its %s out before the join takes a third of the picture',
      (kind) => {
        const { track, clip } = leaving.find((entry) => entry.clip.scene === kind)!;
        const spec = BUILTIN_STYLES.get(clip.styleId)!.options.find(
          (entry) => entry.key === 'exit',
        );
        // The vertical beatmap card hands over to the play instead.
        if (spec === undefined) return;
        const done = clip.start + clip.duration - EARLY[kind as keyof typeof EARLY];
        expect(taken(timeline, track, clip, done)).toBeLessThanOrEqual(MOST_TAKEN);
        // By the end, where a card that only faded would still be leaving, it has all of it.
        const end = clip.start + clip.duration - 1;
        expect(taken(timeline, track, clip, end)).toBeGreaterThan(0.99);
      },
    );
  },
);

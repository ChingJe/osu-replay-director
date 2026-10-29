/**
 * The time line part of a style profile and a video's time line: what of a time line a profile
 * keeps (the cards' switches and lengths, the failure screen, the HUD across cuts, the music of
 * the intro and outro), and a time line with those taken from a profile. The clips that belong to
 * one video (the gameplay clips, the transitions between them, the element spans) stay as they
 * are.
 */

import { DEFAULT_TRANSITION } from '../export/program.ts';
import type { Transition } from '../export/program.ts';
import { programFromTimeline } from '../export/timeline.ts';
import { copyData } from '../field-checks.ts';
import type { ElementSpan, Timeline, TimelineClip } from '../export/timeline.ts';
import type { TimelineDefaults } from './profile.ts';

/**
 * The time line part of `timeline`. A time line has no transition of its own for new cuts:
 * `transition` (the default one unless given) is kept with it.
 */
export function timelineDefaults(
  timeline: Readonly<Timeline>,
  transition: Readonly<Transition> = DEFAULT_TRANSITION,
): TimelineDefaults {
  const { intro, outro, failure, hudContinuity } = programFromTimeline(timeline);
  return copyData({ intro, outro, failure, hudContinuity, transition });
}

/**
 * `timeline` with the cards, the failure screen, the HUD across cuts and the music of
 * `defaults`; its gameplay clips and transitions unchanged, and its element spans too, but cut to
 * a card made shorter (a span left empty goes). The transition new cuts start with is not part of
 * a time line.
 */
export function withTimelineDefaults(
  timeline: Readonly<Timeline>,
  defaults: Readonly<TimelineDefaults>,
): Timeline {
  const { intro, outro, failure } = defaults;
  const slots = {
    playerCard: intro.playerCard,
    beatmapCard: intro.beatmapCard,
    results: outro.results,
  };
  const clips = timeline.clips.map((clip) => {
    if (clip.kind === 'scene') {
      const { enabled, durationMs } = slots[clip.scene];
      return { ...clip, enabled, durationMs };
    }
    if (clip.kind === 'fail') return { ...clip, ...failure };
    return copyData(clip);
  });
  return {
    clips,
    hudContinuity: defaults.hudContinuity,
    music: { intro: intro.music, outro: outro.music },
    spans: spansWithin(timeline.spans, clips),
  };
}

/** `spans` cut to the lengths of the scene clips of `clips`; spans left empty are dropped. */
function spansWithin(spans: readonly ElementSpan[], clips: readonly TimelineClip[]): ElementSpan[] {
  const lengths = new Map<string, number>();
  for (const clip of clips) if (clip.kind === 'scene') lengths.set(clip.id, clip.durationMs);
  const result: ElementSpan[] = [];
  for (const span of spans) {
    const length = lengths.get(span.clipId);
    if (length === undefined) {
      result.push({ ...span });
      continue;
    }
    const end = span.end === null ? null : Math.min(length, span.end);
    if ((span.start ?? 0) >= (end ?? length)) continue;
    result.push({ ...span, end });
  }
  return result;
}

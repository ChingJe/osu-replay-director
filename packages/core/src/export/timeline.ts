/**
 * The time line of a video as the studio edits it: one list of clips, as in a video editor. The
 * intro cards, the kept parts of the play (gameplay clips, which are what the segment editor
 * calls segments), the transitions between them, the failure screen and the results are all
 * clips; elements of the layout show in the clips of their scenes, or only in their spans.
 *
 * It holds the same choices as `ProgramSettings` (which the segment editor and version 1 export
 * jobs use), in this order: {@link timelineFromProgram} and {@link programFromTimeline}
 * convert between the two, and `buildProgram` makes the video's schedule from either.
 *
 * The clips always come in this order: the player card, the beatmap card, the gameplay clips
 * with a transition between each two, the failure screen (used only when the play fails) and
 * the results. Scene clips can be switched off and keep their length.
 */

import type { PlacedElement } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { DEFAULT_TRANSITION } from './program.ts';
import type {
  FailureSettings,
  HudContinuity,
  IntroSettings,
  OutroSettings,
  ProgramSettings,
  Segment,
  Transition,
} from './program.ts';

/** A clip's id: unique in its time line. */
export const CLIP_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;

/** The scenes a scene clip can show (the failure card belongs to the failure clip). */
export type SceneClipScene = Exclude<SceneKind, 'failCard'>;

/**
 * - `scene`: an intro or outro card, shown for `durationMs` (2,000–10,000 ms) when `enabled`.
 * - `gameplay`: the play from beatmap time `start` to `end`. Both null: the whole play, from
 *   the player's start to its end (the only gameplay clip then); otherwise both are numbers.
 * - `transition`: what joins the gameplay clips before and after it.
 * - `fail`: the failure effect and card of a play that fails (see `FailureSettings`).
 */
export type TimelineClip =
  | { kind: 'scene'; id: string; scene: SceneClipScene; enabled: boolean; durationMs: number }
  | { kind: 'gameplay'; id: string; start: number | null; end: number | null }
  | { kind: 'transition'; id: string; transition: Transition }
  | ({ kind: 'fail'; id: string } & FailureSettings);

/**
 * When an element shows within one clip, in the clip's own time: beatmap ms for a gameplay
 * clip, ms from the clip's start for any other. Null bounds are the clip's edges. An element
 * with spans shows only within them; one without shows in every clip of its scenes.
 */
export interface ElementSpan {
  elementId: string;
  clipId: string;
  start: number | null;
  end: number | null;
}

export interface Timeline {
  clips: TimelineClip[];
  hudContinuity: HudContinuity;
  music: { intro: IntroSettings['music']; outro: OutroSettings['music'] };
  spans: ElementSpan[];
}

/** The ids of the clips {@link timelineFromProgram} makes. */
const IDS = Object.freeze({
  playerCard: 'player-card',
  beatmapCard: 'beatmap-card',
  fail: 'fail',
  results: 'results',
});

/**
 * The time line of `settings`: the two intro cards, a gameplay clip for each segment (one for
 * the whole play when there are none) with each segment's transition after it but the last's
 * (which nothing plays), the failure screen and the results. It has no element spans.
 */
export function timelineFromProgram(settings: Readonly<ProgramSettings>): Timeline {
  const { intro, outro, failure } = settings;
  const clips: TimelineClip[] = [
    { kind: 'scene', id: IDS.playerCard, scene: 'playerCard', ...intro.playerCard },
    { kind: 'scene', id: IDS.beatmapCard, scene: 'beatmapCard', ...intro.beatmapCard },
  ];
  if (settings.segments.length === 0) {
    clips.push({ kind: 'gameplay', id: 'gameplay-1', start: null, end: null });
  }
  settings.segments.forEach((segment, index) => {
    if (index > 0) {
      const before = settings.segments[index - 1]!;
      clips.push({
        kind: 'transition',
        id: `transition-${index}`,
        transition: { ...before.transition },
      });
    }
    clips.push({
      kind: 'gameplay',
      id: `gameplay-${index + 1}`,
      start: segment.start,
      end: segment.end,
    });
  });
  clips.push({ kind: 'fail', id: IDS.fail, ...failure });
  clips.push({ kind: 'scene', id: IDS.results, scene: 'results', ...outro.results });
  return {
    clips,
    hudContinuity: settings.hudContinuity,
    music: { intro: intro.music, outro: outro.music },
    spans: [],
  };
}

/**
 * The `ProgramSettings` of a time line (one `checkTimeline` accepts): each gameplay clip with
 * numbers is a segment, with the transition after it (the default after the last, which nothing
 * plays); the scene clips and the failure clip give the intro, outro and failure. Element spans
 * have no counterpart and are left out.
 */
export function programFromTimeline(timeline: Readonly<Timeline>): ProgramSettings {
  const segments: Segment[] = [];
  const scenes = new Map<SceneClipScene, { enabled: boolean; durationMs: number }>();
  let failure: FailureSettings | null = null;
  for (const [index, clip] of timeline.clips.entries()) {
    switch (clip.kind) {
      case 'scene':
        scenes.set(clip.scene, { enabled: clip.enabled, durationMs: clip.durationMs });
        break;
      case 'gameplay': {
        if (clip.start === null || clip.end === null) break;
        const next = timeline.clips[index + 1];
        const transition = next?.kind === 'transition' ? next.transition : DEFAULT_TRANSITION;
        segments.push({ start: clip.start, end: clip.end, transition: { ...transition } });
        break;
      }
      case 'fail': {
        const { style, effectMs, showCard, cardMs, continueToOutro } = clip;
        failure = { style, effectMs, showCard, cardMs, continueToOutro };
        break;
      }
      case 'transition':
        break;
    }
  }
  const scene = (kind: SceneClipScene) => {
    const slot = scenes.get(kind);
    if (slot === undefined) throw new RangeError(`The time line has no ${kind} clip`);
    return slot;
  };
  if (failure === null) throw new RangeError('The time line has no failure clip');
  return {
    segments,
    hudContinuity: timeline.hudContinuity,
    intro: {
      playerCard: scene('playerCard'),
      beatmapCard: scene('beatmapCard'),
      music: timeline.music.intro,
    },
    outro: { results: scene('results'), music: timeline.music.outro },
    failure,
  };
}

/** The clips an element shows in by its scenes (gameplay clips, scene clips, the fail clip). */
export function clipsOfElement(
  timeline: Readonly<Timeline>,
  element: Pick<PlacedElement, 'scenes'>,
): TimelineClip[] {
  return timeline.clips.filter((clip) => {
    if (clip.kind === 'gameplay') return element.scenes.includes('gameplay');
    if (clip.kind === 'scene') return element.scenes.includes(clip.scene);
    if (clip.kind === 'fail') return element.scenes.includes('failCard');
    return false;
  });
}

/**
 * `timeline` with the spans of elements no longer in the layout (or of scenes they left) taken
 * out, so that it stays valid with the layout it goes with.
 */
export function pruneSpans(
  timeline: Readonly<Timeline>,
  elements: readonly Pick<PlacedElement, 'id' | 'scenes'>[],
): Timeline {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const spans = timeline.spans.filter((span) => {
    const element = byId.get(span.elementId);
    if (element === undefined) return false;
    return clipsOfElement(timeline, element).some((clip) => clip.id === span.clipId);
  });
  return spans.length === timeline.spans.length ? { ...timeline } : { ...timeline, spans };
}

/**
 * Adding an element to the video (`addElement`): a new track with a clip of the type, in the
 * type's default style at its own place. The clip of a HUD or information type covers the
 * playfield clip under the time (the first one that is on when none is) and reads the replay in
 * step with it; one that is seen only at times (the skip button, the countdown) is cut to the
 * times the play shows it. A text starts at the time and lasts to the end of the clip it is over
 * (a card, or the playfield). The track goes in the folder of its category when the time line has
 * it, else under the cards (over them, for the kinds the user adds). With a `track` the clip goes
 * on that track when it is free for it, else on a new one.
 */

import { playfieldVideoSpans } from '../appearance.ts';
import { clipEnd, REPLAY_ELEMENT_TYPES, TIME_EPSILON } from '../clips.ts';
import type { ElementClip, PlayfieldClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { newElementSkin } from '../clip-skins.ts';
import { newClipTheme } from '../clip-theme.ts';
import { elementCategory, newElementLook } from '../element-look.ts';
import { shapeOf } from '../frame-shape.ts';
import { CATEGORY_GROUPS, CLIP_DEFAULTS, restingTransform, videoTrack } from '../element-tracks.ts';
import { EDIT_LIMITS, MIN_CLIP_MS } from '../limits.ts';
import { structureTracks } from '../structure-tracks.ts';
import { ELEMENT_TYPE_INFO } from '../../styles/element-types.ts';
import { clipDrawsSkin } from '../../styles/skin-reads.ts';
import { allIds, newId, refuse, snap } from './draft.ts';
import type { Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

/** How long a text lasts when it is over no clip, ms. */
const TEXT_MS = 5000;

type AddElement = Extract<TimelineEdit, { op: 'addElement' }>;

/** The enabled playfield clips of the time line, in time order. */
function playfieldClips(draft: Draft): PlayfieldClip[] {
  return draft.tl.video
    .flatMap((track) => track.clips)
    .filter((clip): clip is PlayfieldClip => clip.kind === 'playfield' && !clip.disabled)
    .sort((a, b) => a.start - b.start);
}

/** The enabled clip of the structure (a card or the playfield) that is on at `at`; null for none. */
function structureClipAt(draft: Draft, at: number): VideoClip | null {
  const { playfield, cards } = structureTracks(draft.tl);
  const rate = draft.tl.clockRate;
  for (const track of draft.tl.video) {
    if (track.id !== playfield && track.id !== cards) continue;
    for (const clip of track.clips) {
      if (clip.disabled) continue;
      if (clip.start <= at + TIME_EPSILON && at < clipEnd(clip, rate) - TIME_EPSILON) return clip;
    }
  }
  return null;
}

/** Which video time of the play the replay shows at `at` over playfield clip `play`. */
function replayAt(draft: Draft, play: Readonly<PlayfieldClip>, at: number): { inPoint: number } {
  return { inPoint: play.inPoint + (at - play.start) * draft.tl.clockRate };
}

/** The clips (without ids) the new element has: where, how long and what of the replay. */
function clipRuns(
  draft: Draft,
  edit: AddElement,
): { start: number; duration: number; replay: { inPoint: number } | null }[] {
  const { type } = edit;
  const rate = draft.tl.clockRate;
  const reads = REPLAY_ELEMENT_TYPES.includes(type);
  if (type === 'text') {
    const at = snap(draft, Math.max(0, edit.at));
    const over = structureClipAt(draft, at);
    const end = over === null ? at + TEXT_MS : clipEnd(over, rate);
    const duration = Math.max(MIN_CLIP_MS, end - at);
    return [
      {
        start: at,
        duration,
        replay: over?.kind === 'playfield' ? replayAt(draft, over, at) : null,
      },
    ];
  }
  const plays = playfieldClips(draft);
  if (plays.length === 0) refuse('Add a playfield first: there is nothing to show this over');
  const over = structureClipAt(draft, edit.at);
  const play =
    over?.kind === 'playfield' ? over : (plays.find((p) => p.start >= edit.at) ?? plays[0]!);
  const appears = draft.ctx.facts.appears[type];
  if (appears === undefined) {
    return [
      {
        start: play.start,
        duration: clipEnd(play, rate) - play.start,
        replay: reads ? replayAt(draft, play, play.start) : null,
      },
    ];
  }
  const spans = playfieldVideoSpans(play, rate, appears).filter(
    (span) => span.end - span.start >= MIN_CLIP_MS,
  );
  if (spans.length === 0)
    refuse(`This play never shows a ${ELEMENT_TYPE_INFO[type].name.toLowerCase()}`);
  return spans.map((span) => ({
    start: span.start,
    duration: span.end - span.start,
    replay: replayAt(draft, play, span.start),
  }));
}

/** Whether `track` is unlocked and free over the `runs`. */
function freeFor(
  track: Readonly<VideoTrack>,
  runs: readonly { start: number; duration: number }[],
  rate: number,
): boolean {
  if (track.locked) return false;
  return runs.every((run) =>
    track.clips.every(
      (clip) =>
        clip.start >= run.start + run.duration - TIME_EPSILON ||
        clipEnd(clip, rate) <= run.start + TIME_EPSILON,
    ),
  );
}

/**
 * Where a new element track goes in the video list: in the folder of its category when the time
 * line has it (as its last member); else, for the kinds the user adds, on top, and for the HUD and
 * the widgets just under the cards track (on top without one).
 */
function placeTrack(
  draft: Draft,
  track: VideoTrack,
  category: ReturnType<typeof elementCategory>,
): void {
  const list = draft.tl.video;
  const { cards } = structureTracks(draft.tl);
  const folder = CATEGORY_GROUPS[category];
  const group = draft.tl.groups.find((entry) => entry.id === folder.id && entry.kind === 'video');
  if (group !== undefined) {
    let last = -1;
    list.forEach((entry, index) => {
      if (entry.group === group.id) last = index;
    });
    track.group = group.id;
    list.splice(last + 1, 0, track);
    return;
  }
  const under = list.findIndex((entry) => entry.id === cards);
  if (category !== 'overlays' && under >= 0) list.splice(under, 0, track);
  else list.push(track);
}

/** The id of a new track of `type`: its kebab-case name, with a number after it if that is taken. */
function trackIdOf(draft: Draft, type: string): string {
  return newId(
    draft,
    type.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
  );
}

export function addElement(draft: Draft, edit: AddElement): Outcome {
  const { type } = edit;
  const look = newElementLook(type, null, draft.ctx.styles, shapeOf(draft.tl));
  if (look === null) refuse(`No style draws a ${ELEMENT_TYPE_INFO[type].name.toLowerCase()}`);
  const theme = newClipTheme(draft.tl, draft.ctx.fallbackTheme);
  const runs = clipRuns(draft, edit);
  // An element drawn in a style of the skin's images takes the skin and the switch of the playfield
  // clip it covers (the same clip its replay is aligned with), once.
  const drawsSkin = clipDrawsSkin(draft.ctx.styles, { type, styleId: look.styleId });
  const taken = allIds(draft);
  const clips: ElementClip[] = [];
  const trackId = trackIdOf(draft, type);
  runs.forEach((run, index) => {
    clips.push({
      id: newId(draft, `${trackId}-${index + 1}`, taken),
      kind: 'element',
      start: run.start,
      ...CLIP_DEFAULTS,
      type,
      ...look,
      theme,
      // There is always a playfield here (an element but a text one is refused without one).
      ...(drawsSkin ? newElementSkin(draft.tl, run.start) : {}),
      anchor: 'auto',
      duration: run.duration,
      replay: run.replay,
      media: { inPoint: 0, speed: 1 },
      transform: restingTransform(),
    });
  });
  const pointed =
    edit.track === undefined || edit.track === null
      ? undefined
      : draft.tl.video.find((track) => track.id === edit.track);
  let target =
    pointed !== undefined && freeFor(pointed, runs, draft.tl.clockRate) ? pointed : undefined;
  if (target === undefined) {
    if (draft.tl.video.length >= EDIT_LIMITS.videoTracks) {
      refuse(`A time line holds at most ${EDIT_LIMITS.videoTracks} video tracks`);
    }
    target = videoTrack(trackId, ELEMENT_TYPE_INFO[type].name, []);
    placeTrack(draft, target, elementCategory({ type, styleId: look.styleId }));
  }
  const total = [...draft.tl.video, ...draft.tl.audio].reduce((sum, t) => sum + t.clips.length, 0);
  if (total + clips.length > EDIT_LIMITS.clips) {
    refuse(`A time line holds at most ${EDIT_LIMITS.clips} clips`);
  }
  (target.clips as VideoClip[]).push(...clips);
  target.clips.sort((a, b) => a.start - b.start);
  for (const clip of clips) draft.touched.add(clip.id);
  draft.tracks.add(target.id);
  draft.places = null;
  return { label: `Add ${ELEMENT_TYPE_INFO[type].name}`, select: clips.map((clip) => clip.id) };
}

// Helpers of the tests of the edit operations: a context on a 50 fps grid (20 ms frames), and
// `ok` / `refused`, which also check that the input is never changed and the result is valid.
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { expect } from 'vitest';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { onePlay } from '../src/edit/plays.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import {
  audioTrack,
  element,
  FACTS,
  gameplay,
  media,
  playAudio,
  scene,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

export const CTX: EditContext = {
  styles: BUILTIN_STYLES,
  boxOnStyleChange: () => 'keep' as const,
  keepsAspect: () => false,
  fallbackTheme: CLASSIC_THEME,
  fallbackSkin: DEFAULT_PLAYFIELD_SEED,
  facts: onePlay(FACTS),
  frameMs: 20,
  mediaLengths: new Map(),
  resolvedRects: new Map([
    ['playfield', { x: 480, y: 0, width: 960, height: 1080 }],
    [lookKey(element('x', 'video', 0, 100)), { x: 100, y: 100, width: 320, height: 180 }],
    [lookKey(element('x', 'text', 0, 100)), { x: 100, y: 100, width: 320, height: 180 }],
  ]),
};

/** The time line problems of `timeline` for the built-in styles (null: valid). */
export function problemOf(timeline: EditTimeline): string | null {
  const assets = timeline.audio.flatMap((track) =>
    track.clips.flatMap((clip) => (clip.kind === 'media' ? [clip.source.asset] : [])),
  );
  const several = timeline.others === undefined ? {} : ({ severalPlays: true } as const);
  return editTimelineProblem(timeline, { looks: 'stored', assets, ...several });
}

/** Applies an edit that must succeed: the input stays as it was and the result is valid. */
export function ok(
  timeline: EditTimeline,
  edit: TimelineEdit,
  context: EditContext = CTX,
): { timeline: EditTimeline; label: string; select: string[] | undefined; history: boolean } {
  const before = JSON.stringify(timeline);
  const result = applyEdit(timeline, edit, context);
  expect(JSON.stringify(timeline)).toBe(before);
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  expect(problemOf(result.timeline)).toBeNull();
  return {
    timeline: result.timeline,
    label: result.label,
    select: result.select,
    history: result.history,
  };
}

/** Applies an edit that must be refused: the input stays as it was; gives the reason. */
export function refused(
  timeline: EditTimeline,
  edit: TimelineEdit,
  context: EditContext = CTX,
): string {
  const before = JSON.stringify(timeline);
  const result = applyEdit(timeline, edit, context);
  expect(JSON.stringify(timeline)).toBe(before);
  if (result.ok) throw new Error(`expected a refusal, got: ${result.label}`);
  return result.reason;
}

/** A clip of a result by id. */
export function clipOf(timeline: EditTimeline, id: string) {
  for (const track of [...timeline.video, ...timeline.audio]) {
    const clip = track.clips.find((candidate) => candidate.id === id);
    if (clip !== undefined) return clip;
  }
  return undefined;
}

/** The ids of a track's clips, in order. */
export function idsOf(timeline: EditTimeline, trackId: string): string[] {
  const track = [...timeline.video, ...timeline.audio].find(
    (candidate) => candidate.id === trackId,
  );
  return track === undefined ? [] : track.clips.map((clip) => clip.id);
}

/**
 * A small time line: V1 `main` (two touching playfield clips g1 g2 and a card), V2 `over` (two
 * text clips), V3 `cam` (a video clip v1 of `custom-video`), A1 `game` (the play's sound pa1 pa2,
 * linked to g1 g2) and A2 `voice` (the video's sound m1, linked to v1).
 */
export function scenario(): EditTimeline {
  return timeline({
    video: [
      videoTrack('main', [
        gameplay('g1', 0, 1000, 21_000),
        gameplay('g2', 20_000, 21_000, 41_000),
        scene('card', 40_000, 5000),
      ]),
      videoTrack('over', [element('e1', 'text', 5000, 3000), element('e2', 'text', 12_000, 2000)]),
      videoTrack('cam', [element('v1', 'video', 30_000, 8000)]),
    ],
    audio: [
      audioTrack('game', [
        playAudio('pa1', 0, 1000, 21_000),
        playAudio('pa2', 20_000, 21_000, 41_000),
      ]),
      audioTrack('voice', [media('m1', 30_000, 8000)]),
    ],
    links: [
      { id: 'link-g1', clips: ['g1', 'pa1'], fadesLinked: true },
      { id: 'link-g2', clips: ['g2', 'pa2'], fadesLinked: true },
      { id: 'link-v1', clips: ['m1', 'v1'], fadesLinked: true },
    ],
  });
}

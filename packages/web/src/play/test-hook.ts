/**
 * A read-only view of the running playback for the end-to-end tests,
 * exposed as `window.__ordTest`. It only exists in builds made with
 * `ORD_TEST_HOOKS=1` (see `vite.config.ts`); in other builds the code below is
 * removed as dead code.
 */

import { DEFAULT_BOARD_QUERY } from '@ord/core';
import type { BoardQuery, GameFrame, ProcessedBeatmap, ProjectMeta } from '@ord/core';
import { audioSchedule } from '@ord/core/edit';
import type { AudioSchedule, EditContext, EditTimeline, TimelineEdit } from '@ord/core/edit';
import type { TimelineRange } from '../playback/timeline-range.ts';
import type { PlaybackSession } from '../playback/session.ts';
import { liveTextValues } from '../render/hud/live-text.ts';
import type { DrawnPart } from '../render/hud/hud.ts';

/** How often Auto was generated again in the playback (a change of its cursor), and the latest frames. */
export interface AutoGenerations {
  count: number;
  frames: readonly GameFrame[];
}

/** A number that changes with the cursor's path. */
function pathChecksum(frames: readonly GameFrame[]): number {
  let sum = 0;
  frames.forEach((frame, k) => {
    if (frame.position) sum += (frame.position.x + 2 * frame.position.y) * ((k % 97) + 1);
  });
  return Math.round(sum % 1e9);
}

type Snapshot = NonNullable<ReturnType<NonNullable<Window['__ordTest']>['playback']>>;

/** What the leaderboard the `query` names holds, as the hook reports it; null until loaded. */
function boardOf(session: PlaybackSession, query: Readonly<BoardQuery>): Snapshot['leaderboard'] {
  const board = session.widgetSources?.boards(query);
  return board == null
    ? null
    : {
        filter: board.filter,
        order: board.order,
        size: board.size,
        players: board.scores.map((score) => score.user.username),
      };
}

/** The widget frame of `session` as plain data, with the board `query` names as its `leaderboard`. */
function widgetsOf(session: PlaybackSession, query: Readonly<BoardQuery>) {
  const frame = session.hud.widgets;
  if (!frame) return null;
  const { board, ...plain } = frame;
  return structuredClone({ ...plain, leaderboard: board(query) });
}

/** Exposes the playback until `signal` aborts. Does nothing outside test builds. */
export function exposePlaybackHook(
  session: () => PlaybackSession,
  auto: Readonly<AutoGenerations> | null,
  range: TimelineRange,
  beatmap: ProcessedBeatmap,
  gains: () => { master: number; music: number; effects: number },
  elements: () => readonly DrawnPart[],
  framesDrawn: () => number,
  /** The boards the video currently asks for: the first is the one the hook reports as `leaderboard`. */
  boards: () => readonly Readonly<BoardQuery>[],
  signal: AbortSignal,
): void {
  if (!__ORD_TEST_HOOKS__) return;
  const hook: NonNullable<Window['__ordTest']> = {
    playback() {
      const current = session();
      const game = current.game;
      const counts = game.counts;
      return {
        status: current.status,
        playing: current.playing,
        time: current.time,
        range,
        objectCount: beatmap.hitObjects.length,
        judged: game.objects.filter((object) => object.result !== null).length,
        counts: { ...counts },
        combo: game.combo,
        maxCombo: game.maxCombo,
        score: game.score,
        accuracy: game.accuracy,
        speed: current.playbackSpeed,
        framesDrawn: framesDrawn(),
        gains: gains(),
        autoGenerations: auto ? { count: auto.count, checksum: pathChecksum(auto.frames) } : null,
        hudTime: current.hudTime,
        hud: {
          unstableRate: current.hud.hitError.unstableRate,
          marks: current.hud.hitError.marks.length,
          judgements: { ...current.hud.judgements },
          keys: {
            labels: [...current.hud.keys.labels],
            down: [...current.hud.keys.down],
            counts: [...current.hud.keys.counts],
            pressed: [...current.hud.keys.pressed],
            other: {
              down: [...current.hud.keys.other.down],
              counts: [...current.hud.keys.other.counts],
              pressed: [...current.hud.keys.other.pressed],
            },
          },
        },
        widgets: widgetsOf(current, boards()[0] ?? DEFAULT_BOARD_QUERY),
        elements: elements().map((element) => ({ ...element, box: { ...element.box } })),
        text: liveTextValues(current.hud),
        avatars: current.widgetSources?.avatars.map((avatar) => ({ ...avatar })) ?? null,
        leaderboard: boardOf(current, boards()[0] ?? DEFAULT_BOARD_QUERY),
        boards: boards().map((query) => ({ query, ...boardOf(current, query) })),
      };
    },
  };
  window.__ordTest = hook;
  signal.addEventListener('abort', () => {
    if (window.__ordTest === hook) {
      window.__ordTest = { playback: () => null };
    }
  });
}

/**
 * Exposes the project of the play on screen as `window.__ordTestProject`: the studio's state
 * as it is now, which is a file only once it has been changed. Does nothing outside test builds.
 */
export function exposeProjectHook(
  read: () => { id: string | null; meta: ProjectMeta; project: unknown } | null,
): void {
  if (!__ORD_TEST_HOOKS__) return;
  window.__ordTestProject = () => read();
}

/**
 * Exposes the play's scene data on screen as `window.__ordTestPlayScenes`: a number that names
 * the scene data now made (the same number while it is the same data, another when it was made
 * again), or null when it cannot be made. Does nothing outside test builds.
 */
export function exposeScenesHook(scenes: { playScenes(): Promise<object | null> }): void {
  if (!__ORD_TEST_HOOKS__) return;
  const names = new WeakMap<object, number>();
  let count = 0;
  window.__ordTestPlayScenes = async () => {
    const made = await scenes.playScenes();
    if (made === null) return null;
    if (!names.has(made)) names.set(made, ++count);
    return names.get(made)!;
  };
}

/**
 * Exposes the studio's edit as `window.__ordTestEdit`: applies one timeline edit as a user's edit
 * would be (one step of the history) and gives the reason it was refused, or null. Does nothing
 * outside test builds.
 */
export function exposeEditHook(apply: (edit: TimelineEdit) => string | null): void {
  if (!__ORD_TEST_HOOKS__) return;
  window.__ordTestEdit = apply;
}

/**
 * Exposes the audio schedule of the open project's time line as `window.__ordTestSchedule`, the
 * whole video without solo, as the export plans it: what a sound clip plays when, which a picture
 * cannot show. Null when no project is open. Does nothing outside test builds.
 */
export function exposeScheduleHook(
  open: () => { timeline: EditTimeline; editContext(): EditContext } | null,
  frameMs: () => number,
): void {
  if (!__ORD_TEST_HOOKS__) return;
  window.__ordTestSchedule = (): AudioSchedule | null => {
    const state = open();
    if (state === null) return null;
    return audioSchedule(state.timeline, state.editContext().facts, {
      preview: false,
      solo: new Set(),
      range: null,
      offline: new Set(),
      frameMs: frameMs(),
    });
  };
}

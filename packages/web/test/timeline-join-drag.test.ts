/**
 * The marks of a card join on the timeline: which edges of its chip can be dragged, the drag of an
 * edge (one step of the history, on the frame grid, within the lengths a transition can have), the
 * offer to make the dragged length the default, and what making it the default does.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_TIMELINE_RULES, TRANSITION_LIMITS, effectiveTransition } from '@ord/core/edit';
import type { EditTimeline, Transition } from '@ord/core/edit';
import { defaultLayout } from '@ord/core';
import type { Prefs } from '../src/prefs/prefs.ts';
import { cardDefaultFrom, makeCardDefault } from '../src/studio/card-default.ts';
import type { StudioProject } from '../src/project/project.ts';
import { CardDefaultOffer } from '../src/studio/timeline/card-default-offer.ts';
import { joinEdgeDrag } from '../src/studio/timeline/join-drag.ts';
import { draggableEdges } from '../src/studio/timeline/join-view.ts';
import type { PointerHost } from '../src/studio/timeline/pointer.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const defaultPrefs = (): Prefs => DEFAULT_PREFS;

const FRAME = 1000 / 60;
const PX_PER_MS = 0.1;
const CARD_SIDE: Transition = {
  kind: 'crossfade',
  durationMs: 800,
  align: 'card',
  fadeGameplaySound: false,
};
const CENTRED: Transition = { ...CARD_SIDE, align: 'center' };

function setUp() {
  const layout = defaultLayout();
  const project = {
    layout,
    timeline: newTimeline(layout, FACTS),
    inOut: { in: null, out: null },
  } as StudioProject;
  const state = newState(project, FACTS);
  const pointer: PointerHost = {
    state,
    frameMs: () => FRAME,
    facts: () => FACTS,
    pxPerMs: () => PX_PER_MS,
    snapping: () => true,
    playhead: () => 0,
    markers: () => [],
    timeAt: (x) => x / PX_PER_MS,
    laneAt: () => null,
    guide() {},
  };
  const clips = () => state.timeline.video.flatMap((track) => track.clips);
  const play = () => clips().find((clip) => clip.kind === 'gameplay')!;
  const results = () => clips().find((clip) => clip.kind === 'scene' && clip.scene === 'results')!;
  const join = (id: string) =>
    effectiveTransition(state.timeline as EditTimeline, id, { facts: FACTS, frameMs: FRAME })!;
  const set = (id: string, transition: Transition) =>
    state.edit({ op: 'setTransition', clip: id, transition });
  const lengthOf = (id: string): number => {
    const clip = clips().find((entry) => entry.id === id)!;
    const transition = 'transitionIn' in clip ? clip.transitionIn : null;
    return transition !== null && 'durationMs' in transition ? transition.durationMs : -1;
  };
  return { state, pointer, play, results, join, set, lengthOf };
}

const at = (time: number) => ({ clientX: time * PX_PER_MS, clientY: 0 }) as PointerEvent;

describe('the edges of a card join that can be dragged', () => {
  it('are the far edge when the window is on the card, both when it is centred, none for a cut', () => {
    const { play, results, join, set } = setUp();
    // The default: a window on the card before the play, and on the card after it.
    expect(draggableEdges(join(play().id))).toEqual(['start']);
    expect(draggableEdges(join(results().id))).toEqual(['end']);
    set(play().id, CENTRED);
    expect(draggableEdges(join(play().id))).toEqual(['start', 'end']);
    set(play().id, { kind: 'cut' });
    expect(draggableEdges(join(play().id))).toEqual([]);
  });
});

describe('dragging an edge of a card join', () => {
  it('changes the length from the far edge of a window on the card, in whole frames', () => {
    const { state, pointer, play, join, lengthOf } = setUp();
    const id = play().id;
    const { start } = join(id);
    expect(lengthOf(id)).toBe(800);
    const drag = joinEdgeDrag(pointer, at(start), id, 'start', new CardDefaultOffer());
    drag.move(at(start - 111));
    drag.move(at(start - 700));
    expect(drag.finish(at(start - 700))).toBe(true);
    // 700 ms further from the cut, on the frame grid.
    const length = lengthOf(id);
    expect(length).toBeGreaterThan(1495);
    expect(length).toBeLessThan(1505);
    expect(Math.abs(length / FRAME - Math.round(length / FRAME))).toBeLessThan(1e-6);
    // The clips did not move.
    expect(join(id).cut).toBe(play().start);
    // One step of the history.
    expect(state.undo()).toContain('transition');
    expect(lengthOf(id)).toBe(800);
  });

  it('grows a window on the card of the results from its end', () => {
    const { pointer, results, join, lengthOf } = setUp();
    const id = results().id;
    const { end } = join(id);
    const drag = joinEdgeDrag(pointer, at(end), id, 'end', new CardDefaultOffer());
    drag.move(at(end + 300));
    expect(drag.finish(at(end + 300))).toBe(true);
    expect(lengthOf(id)).toBeGreaterThan(1095);
    expect(lengthOf(id)).toBeLessThan(1105);
  });

  it('moves a centred window evenly on both sides: the length is twice the edge’s distance', () => {
    const { pointer, play, join, set, lengthOf } = setUp();
    const id = play().id;
    set(id, CENTRED);
    const { end, cut } = join(id);
    expect(end - cut).toBe(400);
    const drag = joinEdgeDrag(pointer, at(end), id, 'end', new CardDefaultOffer());
    drag.move(at(end + 300));
    expect(drag.finish(at(end + 300))).toBe(true);
    expect(lengthOf(id)).toBeGreaterThan(1395);
    expect(lengthOf(id)).toBeLessThan(1405);
    // The start edge, taken towards the cut, shortens it the same way.
    const again = joinEdgeDrag(pointer, at(join(id).start), id, 'start', new CardDefaultOffer());
    again.move(at(join(id).start + 500));
    expect(again.finish(at(0))).toBe(true);
    expect(lengthOf(id)).toBeGreaterThan(395);
    expect(lengthOf(id)).toBeLessThan(405);
  });

  it('stays within the lengths a transition can have', () => {
    const { pointer, play, join, lengthOf } = setUp();
    const id = play().id;
    const { start } = join(id);
    const drag = joinEdgeDrag(pointer, at(start), id, 'start', new CardDefaultOffer());
    drag.move(at(start - 100_000));
    expect(lengthOf(id)).toBe(TRANSITION_LIMITS.crossfade.max);
    drag.move(at(start + 100_000));
    expect(lengthOf(id)).toBe(TRANSITION_LIMITS.crossfade.min);
    drag.finish(at(0));
  });

  it('starts from the length that was set, not the one the clips around the cut leave', () => {
    const { state, pointer, results, join, set, lengthOf } = setUp();
    const id = results().id;
    // A card of one second with 1.5 s set: it plays for one second, and says it was shortened.
    state.edit({
      op: 'trim',
      clips: [id],
      edge: 'end',
      to: results().start + 1000,
      push: true,
      alone: false,
    });
    set(id, { ...CARD_SIDE, durationMs: 1500 });
    expect(join(id).shortened).toBe(true);
    expect(join(id).duration).toBe(1000);
    const { end } = join(id);
    const drag = joinEdgeDrag(pointer, at(end), id, 'end', new CardDefaultOffer());
    // Four pixels: past the threshold of a drag, and 40 ms.
    drag.move(at(end + 40));
    drag.finish(at(end + 40));
    expect(lengthOf(id)).toBeGreaterThan(1450);
    expect(lengthOf(id)).toBeLessThan(1550);
    // Going back to where it began leaves what was set.
    const dragged = lengthOf(id);
    const back = joinEdgeDrag(pointer, at(end), id, 'end', new CardDefaultOffer());
    back.move(at(end + 200));
    back.move(at(end));
    expect(back.finish(at(end))).toBe(false);
    expect(lengthOf(id)).toBe(dragged);
  });

  it('changes nothing when it ends where it began, and can be taken back', () => {
    const { state, pointer, play, join, lengthOf } = setUp();
    const id = play().id;
    const { start } = join(id);
    const small = joinEdgeDrag(pointer, at(start), id, 'start', new CardDefaultOffer());
    small.move(at(start - 1));
    expect(small.finish(at(start))).toBe(false);
    expect(lengthOf(id)).toBe(800);
    const offer = new CardDefaultOffer();
    const drag = joinEdgeDrag(pointer, at(start), id, 'start', offer);
    drag.move(at(start - 500));
    expect(lengthOf(id)).not.toBe(800);
    drag.cancel();
    expect(lengthOf(id)).toBe(800);
    expect(state.dragging).toBe(false);
    expect(offer.current(state)).toBeNull();
  });

  it('offers to make the length the default until the selection changes', () => {
    const { state, pointer, play, results, join } = setUp();
    const id = play().id;
    const offer = new CardDefaultOffer();
    expect(offer.current(state)).toBeNull();
    state.select({ clips: [id] });
    const { start } = join(id);
    const drag = joinEdgeDrag(pointer, at(start), id, 'start', offer);
    drag.move(at(start - 500));
    drag.finish(at(0));
    expect(offer.current(state)).toBe(id);
    state.select({ clips: [results().id] });
    expect(offer.current(state)).toBeNull();
    // Selecting the clip again does not bring it back.
    state.select({ clips: [id] });
    expect(offer.current(state)).toBeNull();
  });

  it('takes the offer away with an undo, and brings it back with a redo', () => {
    const { state, pointer, play, join } = setUp();
    const id = play().id;
    const offer = new CardDefaultOffer();
    state.select({ clips: [id] });
    const { start } = join(id);
    const drag = joinEdgeDrag(pointer, at(start), id, 'start', offer);
    drag.move(at(start - 500));
    drag.finish(at(0));
    expect(offer.current(state)).toBe(id);
    state.undo();
    expect(offer.current(state)).toBeNull();
    state.redo();
    expect(offer.current(state)).toBe(id);
  });

  it('does nothing at a join between plays', () => {
    const { state, pointer, play } = setUp();
    const id = play().id;
    // A cut in the play: the join is between plays, so its chip has no edges to drag.
    state.select({ clips: [id] });
    state.edit({ op: 'split', clips: [id], at: play().start + 3000, alone: false });
    const second = state.timeline.video[0]!.clips.filter((clip) => clip.kind === 'gameplay')[1]!;
    const drag = joinEdgeDrag(
      pointer,
      at(second.start),
      second.id,
      'start',
      new CardDefaultOffer(),
    );
    drag.move(at(second.start - 400));
    expect(drag.finish(at(0))).toBe(false);
  });
});

describe('making a card join’s transition the default', () => {
  it('is the transition itself for a card and a play', () => {
    const current = { ...CARD_SIDE, durationMs: 1200, fadeGameplaySound: true } as const;
    const before = DEFAULT_TIMELINE_RULES.cardTransition;
    expect(cardDefaultFrom(current, { kind: 'card', card: 'left' }, before)).toEqual(current);
  });

  it('keeps the alignment and the game sound of the default for a join between two cards', () => {
    const before: Transition = { ...CARD_SIDE, fadeGameplaySound: true };
    const current = { ...CENTRED, kind: 'fade', durationMs: 1000 } as const;
    expect(cardDefaultFrom(current, { kind: 'card', card: 'both' }, before)).toEqual({
      kind: 'fade',
      durationMs: 1000,
      align: 'card',
      fadeGameplaySound: true,
    });
  });

  it('takes the usual alignment between two cards when the default is a cut', () => {
    const current = { ...CENTRED, durationMs: 1000 } as const;
    expect(cardDefaultFrom(current, { kind: 'card', card: 'both' }, { kind: 'cut' })).toEqual({
      ...CARD_SIDE,
      durationMs: 1000,
    });
  });

  it('writes the settings and tells it in a toast', () => {
    const { state, play, set } = setUp();
    const id = play().id;
    set(id, { ...CARD_SIDE, durationMs: 1200 });
    let prefs = defaultPrefs();
    const toasts: string[] = [];
    makeCardDefault(
      {
        state,
        prefs: () => prefs,
        applyPrefs: (next) => {
          prefs = next;
        },
        toast: (message) => void toasts.push(message),
      },
      id,
    );
    expect(prefs.export.timeline.cardTransition).toEqual({ ...CARD_SIDE, durationMs: 1200 });
    // Nothing else of the rules changed.
    expect(prefs.export.timeline.transition).toEqual(DEFAULT_TIMELINE_RULES.transition);
    expect(toasts).toEqual(['New projects start with a 1.2 s crossfade at the cards']);
  });

  it('does nothing for a cut or a join between plays', () => {
    const { state, play, set } = setUp();
    const id = play().id;
    set(id, { kind: 'cut' });
    let applied = 0;
    makeCardDefault(
      {
        state,
        prefs: () => defaultPrefs(),
        applyPrefs: () => void applied++,
        toast: () => void applied++,
      },
      id,
    );
    expect(applied).toBe(0);
  });
});

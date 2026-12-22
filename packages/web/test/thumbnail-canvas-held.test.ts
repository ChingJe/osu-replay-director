/**
 * The pointer and the wheel on the thumbnail's canvas, against stand-ins for the page: the zoom of
 * the avatar and the drag that follows it are each one step, and neither outlives what it was begun on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PictureFrame, ThumbnailElement } from '@ord/core';
import { leaveHalfDone } from '../src/project/half-done.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { ThumbnailCanvas } from '../src/thumbnail/canvas-view.ts';
import { findElement, updateElement } from '../src/thumbnail/design-edit.ts';
import { Nudge } from '../src/ui/nudge.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

const AVATAR = { sha256: 'a'.repeat(64), type: 'png', name: 'a.png' } as const;

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  document.createElement = ((tag: string) => {
    const made = new FakeElement(tag);
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('window', globalThis);
});
afterEach(() => {
  leaveHalfDone();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A project whose thumbnail is one avatar layer showing a chosen picture. */
function avatarProject() {
  const project = wholeProject();
  const element = {
    id: 'avatar',
    type: 'image',
    source: 'avatar',
    name: 'Avatar',
    x: 0,
    y: 0,
    w: 200,
    h: 200,
    rotation: 0,
    hidden: false,
    locked: false,
  } as unknown as ThumbnailElement;
  const player = { avatar: { asset: AVATAR, frame: { x: 0, y: 0, scale: 1 } } };
  return {
    ...project,
    thumbnail: { ...project.thumbnail, layers: [element], player },
  };
}

/** The canvas over `state`, wired as the thumbnail's workspace wires it. */
function canvasOver(state: StudioState) {
  const design = () => state.committed.thumbnail;
  const nudge = new Nudge<{ x: number; y: number }>({
    show: (id, start, dx, dy) =>
      state.preview({
        thumbnail: updateElement(design(), id, { x: start.x + dx, y: start.y + dy }),
      }),
    finish: () => state.finish('Nudge Avatar'),
    cancel: () => void state.cancel(),
  });
  const canvas = new ThumbnailCanvas({
    pressed: () => nudge.end(),
    scene: () => ({ design: design() }) as never,
    selected: () => 'avatar',
    styleTag: () => null,
    select: () => {},
    preview: (id, change) => state.preview({ thumbnail: updateElement(design(), id, change) }),
    finish: (label) => state.finish(label),
    cancel: () => void state.cancel(),
    commit: () => {},
    committed: (id) => findElement(design(), id),
    snapping: () => false,
    framing: () => ({ frame: design().player!.avatar!.frame, picture: { w: 400, h: 400 } }),
    previewFraming: (frame: PictureFrame) =>
      state.preview({
        thumbnail: { ...design(), player: { avatar: { asset: AVATAR, frame } } },
      }),
    menu: () => {},
  });
  // As a draw would leave them.
  Reflect.set(canvas, 'boxes', new Map([['avatar', { x: 0, y: 0, w: 200, h: 200 }]]));
  const layer = (canvas.element as unknown as FakeElement).children[1]!;
  Object.assign(layer, {
    setPointerCapture: () => {},
    hasPointerCapture: () => false,
    releasePointerCapture: () => {},
  });
  const fire = (type: string, more: object = {}): void => {
    const event = {
      button: 0,
      pointerId: 1,
      clientX: 30,
      clientY: 30,
      target: layer,
      preventDefault: () => {},
      ...more,
    };
    for (const listener of layer.listeners.get(type) ?? []) listener(event as never);
  };
  return {
    arrow: () => nudge.move('avatar', 10, 0, () => ({ x: 0, y: 0 })),
    wheel: () => fire('wheel', { deltaY: -200 }),
    press: (more?: object) => fire('pointerdown', more),
    drag: (clientX: number, more?: object) => fire('pointermove', { clientX, ...more }),
    up: (more?: object) => fire('pointerup', more),
    loseCapture: () => fire('lostpointercapture'),
  };
}

const scaleOf = (state: StudioState): number =>
  state.committed.thumbnail.player!.avatar!.frame.scale;

/** The labels of the history's steps, newest first; takes them back. */
function steps(state: StudioState): string[] {
  const labels: string[] = [];
  while (state.undoLabel !== null) labels.push(state.undo()!);
  return labels;
}

describe('a zoom of the avatar that is not yet kept', () => {
  it('is kept when the picture is dragged under its layer at once', () => {
    const state = newState(avatarProject(), FAILED);
    const { wheel, press, drag, up } = canvasOver(state);
    wheel();
    press({ shiftKey: true });
    drag(60);
    up();
    vi.runAllTimers();
    expect(scaleOf(state)).toBeGreaterThan(1);
    expect(steps(state)).toHaveLength(2);
  });

  it('is a step of its own before a move that is held past the quiet time', () => {
    const state = newState(avatarProject(), FAILED);
    const { wheel, press, drag, up } = canvasOver(state);
    wheel();
    press();
    drag(60);
    vi.advanceTimersByTime(400);
    drag(70);
    up();
    expect(findElement(state.committed.thumbnail, 'avatar')!.x).toBe(80);
    expect(scaleOf(state)).toBeGreaterThan(1);
    expect(steps(state)).toEqual(['Move Avatar', 'Zoom of the avatar']);
  });

  it('is forgotten when another version is opened: the next one starts from that version', () => {
    const state = newState(avatarProject(), FAILED);
    const { wheel } = canvasOver(state);
    wheel();
    vi.runAllTimers();
    const oneNotch = scaleOf(state);
    wheel();
    state.reset(avatarProject());
    wheel();
    vi.runAllTimers();
    expect(scaleOf(state)).toBe(oneNotch);
  });

  it('is kept when the screen is taken down', () => {
    const state = newState(avatarProject(), FAILED);
    const { wheel } = canvasOver(state);
    wheel();
    leaveHalfDone();
    expect(state.dragging).toBe(false);
    expect(scaleOf(state)).toBeGreaterThan(1);
  });
});

describe('arrow moves of a layer that are not yet kept', () => {
  it('are a step of their own before a drag that follows at once', () => {
    const state = newState(avatarProject(), FAILED);
    const { arrow, press, drag, up } = canvasOver(state);
    arrow();
    press();
    drag(50);
    vi.runAllTimers();
    drag(50);
    up();
    expect(findElement(state.committed.thumbnail, 'avatar')!.x).toBe(50);
    expect(steps(state)).toEqual(['Move Avatar', 'Nudge Avatar']);
  });
});

describe('a drag on the thumbnail', () => {
  it('goes on when a second pointer presses during it', () => {
    const state = newState(avatarProject(), FAILED);
    const { press, drag, up } = canvasOver(state);
    press();
    drag(50);
    press({ pointerId: 2 });
    up({ pointerId: 2 });
    up();
    expect(state.dragging).toBe(false);
    expect(findElement(state.committed.thumbnail, 'avatar')!.x).toBe(40);
    expect(steps(state)).toEqual(['Move Avatar']);
  });

  it('is taken back when its capture is lost, and the next press drags', () => {
    const state = newState(avatarProject(), FAILED);
    const { press, drag, up, loseCapture } = canvasOver(state);
    press();
    drag(50);
    loseCapture();
    expect(state.dragging).toBe(false);
    press({ pointerId: 2 });
    drag(60, { pointerId: 2 });
    up({ pointerId: 2 });
    expect(findElement(state.committed.thumbnail, 'avatar')!.x).toBe(60);
  });
});

describe('a drag on the thumbnail when what it was made for goes', () => {
  it('moves nothing of another version opened under it', () => {
    const state = newState(avatarProject(), FAILED);
    const { press, drag, up } = canvasOver(state);
    press();
    drag(60);
    state.reset(avatarProject());
    drag(70);
    up();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('is taken back when the screen is taken down', () => {
    const state = newState(avatarProject(), FAILED);
    const { press, drag } = canvasOver(state);
    press();
    drag(60);
    expect(state.dragging).toBe(true);
    leaveHalfDone();
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });
});

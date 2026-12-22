/**
 * The framing editor of chosen pictures, built on a stand-in document: the X and Y fields grey
 * out on an axis no target's picture can move along (with the reason), "Reset framing" writes
 * the whole default framing to every target that has a picture and to no other, and a typed
 * number is shown the way the app's number fields show it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FramedPicture, PictureWrite } from '@ord/core';
import { allOf, fireOnDocument, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { leaveHalfDone } from '../src/project/half-done.ts';
import { newState, project } from './monitor-fixtures.ts';
import { newTimeline } from './project-fixtures.ts';
import type { ScrubConfig } from '../src/ui/number-scrub.ts';

/** The pixel sizes of the stand-in pictures, by sha256. */
const sizes = vi.hoisted(() => new Map<string, { w: number; h: number }>());
vi.mock('../src/assets/picture-size.ts', () => ({
  pictureSizeOf: (sha256: string) => sizes.get(sha256),
}));

/** The number fields made, newest last: their input, and what typing a number into one does. */
const fields = vi.hoisted(
  () =>
    [] as {
      name: string;
      input: Record<string, unknown>;
      commit(value: number): void;
      scrub: ScrubConfig;
    }[],
);
vi.mock('../src/ui/options-form.ts', async (original) => {
  const actual = await original<typeof import('../src/ui/options-form.ts')>();
  return {
    ...actual,
    numberField: (config: { name: string; onCommit(value: number): void; scrub: ScrubConfig }) => {
      const label = document.createElement('label');
      const input = document.createElement('input');
      label.append(input);
      fields.push({
        name: config.name,
        input: input as unknown as Record<string, unknown>,
        commit: config.onCommit,
        scrub: config.scrub,
      });
      return label;
    },
    rangeControl: () => document.createElement('div'),
  };
});

const { framingEditor } = await import('../src/ui/picture-framing-editor.ts');

const FITS = 'The picture fits the frame this way: zoom in to move it.';

const file = (letter: string) => ({
  sha256: letter.repeat(64),
  type: 'png' as const,
  name: `${letter}.png`,
});
const picture = (letter: string, x = 0, y = 0, scale = 1): FramedPicture => ({
  asset: file(letter),
  frame: { x, y, scale },
});

beforeEach(() => {
  installFakeDom();
  // A wide picture and a tall one, and a square: the avatar frame is square.
  fields.length = 0;
  sizes.set('a'.repeat(64), { w: 400, h: 200 });
  sizes.set('b'.repeat(64), { w: 200, h: 400 });
  sizes.set('c'.repeat(64), { w: 100, h: 100 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  sizes.clear();
});

function build(pictures: (FramedPicture | undefined)[], frames: (writes: PictureWrite[]) => void) {
  const root = framingEditor({
    field: 'avatar',
    targets: pictures.map((own) => ({ picture: own })),
    noun: 'selected clips that show it',
    frames,
  })!;
  const cell = (part: 'x' | 'y'): FakeElement =>
    allOf(root as unknown as FakeElement, '.player-framing__axis')[part === 'x' ? 0 : 1]!;
  return { root: root as unknown as FakeElement, cell };
}

describe('the axes the framing editor greys', () => {
  it('greys an axis only when no target can move along it, with the reason', () => {
    // Wide pictures in a square frame overflow across only: Y is greyed.
    const wide = build([picture('a'), picture('a')], () => {});
    expect(wide.cell('x').classList.contains('player-framing__axis--fits')).toBe(false);
    expect(wide.cell('y').classList.contains('player-framing__axis--fits')).toBe(true);
    expect(wide.cell('y').getAttribute('data-tip')).toBe(FITS);
    expect(allOf(wide.cell('y'), 'input')[0]!.disabled).toBe(true);
    expect(allOf(wide.cell('x'), 'input')[0]!.disabled).toBe(false);
  });

  it('keeps an axis open when one target can still move along it', () => {
    const mixed = build([picture('a'), picture('b')], () => {});
    for (const part of ['x', 'y'] as const) {
      expect(mixed.cell(part).classList.contains('player-framing__axis--fits')).toBe(false);
      expect(allOf(mixed.cell(part), 'input')[0]!.disabled).toBe(false);
    }
  });

  it('greys both axes of a picture that fits the frame exactly', () => {
    const square = build([picture('c')], () => {});
    for (const part of ['x', 'y'] as const) {
      expect(square.cell(part).classList.contains('player-framing__axis--fits')).toBe(true);
    }
  });

  it('does not count a zoomed-out picture without a size as one that fits', () => {
    sizes.clear();
    const unknown = build([picture('c')], () => {});
    for (const part of ['x', 'y'] as const) {
      expect(unknown.cell(part).classList.contains('player-framing__axis--fits')).toBe(false);
    }
  });
});

describe('Reset framing of several targets', () => {
  it('writes the whole default framing to every target with a picture and to no other', () => {
    const writes: PictureWrite[][] = [];
    const moved = picture('a', 0.5, -0.25, 2);
    const { root } = build([moved, undefined, picture('b', -1, 1, 3)], (made) => writes.push(made));
    const reset = allOf(root, '[data-studio="player-reframe-avatar"]')[0]!;
    reset.click();
    expect(writes).toHaveLength(1);
    expect(writes[0]!.map((write) => write.target)).toEqual([0, 2]);
    for (const write of writes[0]!) {
      expect(write.picture.frame).toEqual({ x: 0, y: 0, scale: 1 });
    }
    expect(writes[0]![0]!.picture.asset).toEqual(moved.asset);
  });
});

describe('what the framing editor says about the targets it writes', () => {
  it('counts the targets with a picture among the targets it was given, when not all have one', () => {
    const { root } = build([picture('a'), undefined, picture('b')], () => {});
    expect(allOf(root, '.player-framing__of')[0]!.textContent).toBe('2 of 3');
    expect(allOf(root, '[data-studio="player-frame-avatar"]')[0]!.dataset.tip).toContain(
      'Set in 2 of the 3 selected clips that show it.',
    );
    const all = build([picture('a'), picture('b')], () => {});
    expect(allOf(all.root, '.player-framing__of')[0]!.textContent).toBe('');
  });
});

describe('a number typed into X or Y', () => {
  it('is shown without float noise and written clamped to the targets that have a picture', () => {
    const writes: PictureWrite[][] = [];
    build([picture('a', 0.1, 0, 1), undefined, picture('b', 0, 0.3, 2)], (made) =>
      writes.push(made),
    );
    const x = fields.find((field) => field.name === 'player-x-avatar')!;
    x.commit(29);
    expect(x.input.value).toBe('29');
    expect(writes[0]!.map((write) => write.picture.frame.x)).toEqual([0.29, 0.29]);
    // The other parts of each target are kept.
    expect(writes[0]!.map((write) => write.picture.frame.scale)).toEqual([1, 2]);
    expect(writes[0]!.map((write) => write.picture.frame.y)).toEqual([0, 0.3]);
  });

  it('is kept inside −100 to 100 %', () => {
    const writes: PictureWrite[][] = [];
    build([picture('a')], (made) => writes.push(made));
    const x = fields.find((field) => field.name === 'player-x-avatar')!;
    x.commit(250);
    expect(x.input.value).toBe('100');
    expect(writes[0]![0]!.picture.frame.x).toBe(1);
  });
});

/** The preview of an editor over one wide picture: the wheel and a drag of the pointer on it. */
function preview() {
  const writes: PictureWrite[][] = [];
  const { root } = build([picture('a')], (made) => writes.push(made));
  const view = allOf(root, '[data-studio="player-frame-avatar"]')[0]!;
  Object.assign(allOf(view, 'img')[0]!, { naturalWidth: 400, naturalHeight: 200 });
  Object.assign(view, {
    setPointerCapture: () => {},
    removeEventListener: (type: string, listener: unknown): void => {
      const rest = (view.listeners.get(type) ?? []).filter((entry) => entry !== listener);
      view.listeners.set(type, rest);
    },
  });
  const fire = (type: string, more: object): void => {
    for (const listener of view.listeners.get(type) ?? []) {
      listener({ preventDefault: () => {}, button: 0, pointerId: 1, ...more } as never);
    }
  };
  const wheel = (): void => fire('wheel', { deltaY: -200 });
  const press = (): void => fire('pointerdown', { clientX: 0, clientY: 0 });
  const move = (): void => fire('pointermove', { clientX: 20, clientY: 0 });
  const up = (): void => fire('pointerup', {});
  const last = () => writes.at(-1)![0]!.picture.frame;
  const image = allOf(view, 'img')[0]!;
  return { writes, wheel, press, move, up, last, image };
}

describe('a picture dragged in the preview right after it was zoomed', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('keeps the zoom the wheel had not yet written', () => {
    const { wheel, press, move, up, last } = preview();
    wheel();
    press();
    move();
    up();
    vi.runAllTimers();
    expect(last().scale).toBeGreaterThan(1);
    expect(last().x).not.toBe(0);
  });

  it('keeps the zoom written before the panel was drawn again', () => {
    const { wheel, press, move, up, last } = preview();
    wheel();
    vi.runAllTimers();
    press();
    move();
    up();
    expect(last().scale).toBeGreaterThan(1);
    expect(last().x).not.toBe(0);
  });
});

describe('a picture being framed in the preview when what it was drawn for goes', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const anotherVersion = (): void => {
    const state = newState(project(newTimeline()));
    state.reset(project(newTimeline()));
  };

  it('writes no zoom or drag to another version', () => {
    const zoomed = preview();
    zoomed.wheel();
    anotherVersion();
    vi.runAllTimers();
    expect(zoomed.writes).toEqual([]);
    const dragged = preview();
    dragged.press();
    anotherVersion();
    dragged.move();
    dragged.up();
    expect(dragged.writes).toEqual([]);
  });

  it('keeps a zoom and takes a drag back when the screen is taken down', () => {
    const zoomed = preview();
    zoomed.wheel();
    leaveHalfDone();
    expect(zoomed.writes).toHaveLength(1);
    vi.runAllTimers();
    expect(zoomed.writes).toHaveLength(1);
    const dragged = preview();
    dragged.press();
    dragged.move();
    leaveHalfDone();
    dragged.up();
    expect(dragged.writes).toEqual([]);
  });
});

describe('Esc during a drag of the picture in the preview', () => {
  const pressEscape = (): boolean => fireOnDocument('keydown', { code: 'Escape' });
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('puts the picture back and writes nothing at the release', () => {
    const { press, move, up, image, writes } = preview();
    image.dispatch('load');
    press();
    const before = image.style.left;
    move();
    expect(image.style.left).not.toBe(before);
    expect(pressEscape()).toBe(true);
    expect(image.style.left).toBe(before);
    move();
    up();
    expect(image.style.left).toBe(before);
    expect(writes).toEqual([]);
  });

  it('keeps the zoom made just before the drag', () => {
    const { wheel, press, move, up, writes, last } = preview();
    wheel();
    press();
    move();
    pressEscape();
    up();
    vi.runAllTimers();
    expect(writes).toHaveLength(1);
    expect(last().scale).toBeGreaterThan(1);
    expect(last().x).toBe(0);
  });
});

describe('Esc during a drag of the X number', () => {
  it('puts the preview back where it was', () => {
    const { root } = build([picture('a')], () => {});
    const image = allOf(root, 'img')[0]!;
    Object.assign(image, { naturalWidth: 400, naturalHeight: 200 });
    const x = fields.find((field) => field.name === 'player-x-avatar')!;
    const was = x.scrub.shown!();
    x.scrub.live!(0);
    const before = image.style.left;
    x.scrub.live!(80);
    expect(image.style.left).not.toBe(before);
    x.scrub.cancel!(was);
    expect(image.style.left).toBe(before);
  });
});

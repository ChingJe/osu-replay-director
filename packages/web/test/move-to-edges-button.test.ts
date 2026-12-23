/** The button that moves the elements of a vertical video to the edges, and what its notice says. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoveredSides, EditTimeline, ElementClip } from '@ord/core/edit';
import {
  element,
  gameplay,
  timeline,
  transform,
  videoTrack,
} from '../../core/test/edit-fixtures.ts';
import type { PlatformAreas } from '../src/geometry/platform-areas.ts';
import { MoveToEdgesButton } from '../src/studio/monitor/move-to-edges.ts';
import { setToastSlot } from '../src/ui/toast.ts';
import { FakeElement, allOf, installFakeDom } from './fake-dom.ts';
import { newState, project } from './monitor-fixtures.ts';

const COVERED: CoveredSides = { top: 200, bottom: 320, left: 60, right: 120 };

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
  Object.assign(document, { hasFocus: () => true });
  vi.stubGlobal('window', { setTimeout, clearTimeout });
});
afterEach(() => {
  setToastSlot(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

interface Made {
  readonly name: string;
  readonly from: number;
  readonly to: number;
  readonly x?: number;
  readonly locked?: true;
  readonly off?: true;
}

/** A vertical video of a play from 446 to 1136 and `elements`, a track each. */
function video(elements: readonly Made[]): EditTimeline {
  return {
    ...timeline({
      video: [
        videoTrack('main', [
          gameplay('play', 0, 1000, 21_000, {
            transform: transform({ x: 80, y: 446, width: 920, height: 690 }),
          }),
        ]),
        ...elements.map(({ name, from, to, x = 100, locked = false, off = false }, index) =>
          videoTrack(
            `track-${from}-${index}`,
            [
              element(`clip-${from}-${index}`, 'text', 0, 20_000, {
                name,
                disabled: off,
                transform: transform({ x, y: from, width: 300, height: to - from }),
              }),
            ],
            { locked },
          ),
        ),
      ],
    }),
    shape: 'vertical',
  };
}

function button(
  elements: readonly Made[],
  platforms: PlatformAreas = 'shorts',
  covered: CoveredSides | null = COVERED,
) {
  const state = newState(project(video(elements)));
  const chosen = { platforms, covered };
  const made = new MoveToEdgesButton({
    state,
    platforms: () => chosen.platforms,
    covered: () => chosen.covered,
  });
  made.update();
  const node = made.element as unknown as FakeElement;
  return {
    state,
    chosen,
    update: () => made.update(),
    press: () => node.click(),
    shown: () => [node.getAttribute('aria-disabled') !== 'true', node.dataset.tip],
    movedBy: (name: string) =>
      state.timeline.video
        .flatMap((track) => track.clips)
        .filter((clip): clip is ElementClip => clip.kind === 'element' && clip.name === name)
        .map((clip) => clip.transform.position.value[1]),
  };
}

const notices = (): string[] =>
  allOf(FakeElement.body, '.toast .msg').map((message) => message.textContent);

const TIP =
  'Moves what is above the gameplay to the top edge of the safe area, and what is below it to the bottom edge. Sizes and distances stay. Happens once.';
const SONG: Made = { name: 'Song', from: 260, to: 340 };
const COMBO: Made = { name: 'Combo', from: 1340, to: 1500 };

describe('Move to edges', () => {
  it('moves once, as one step that its notice takes back', () => {
    const made = button([SONG, COMBO]);
    expect(made.shown()).toEqual([true, TIP]);
    const before = made.state.project.timeline;
    made.press();
    expect([...made.movedBy('Song'), ...made.movedBy('Combo')]).toEqual([-60, 100]);
    expect(made.state.undoLabel).toBe('Move to edges');
    expect(notices()).toEqual(['Moved 2 clips for YouTube Shorts.']);
    expect(made.shown()).toEqual([false, 'Already at the edges']);
    // Pressed again, there is no further step.
    made.state.say(null);
    made.press();
    expect(notices()).toHaveLength(1);
    // Nor is a refusal said: the button did not ask.
    expect(made.state.status).toBeNull();
    allOf(FakeElement.body, '[data-toast-action]')[0]!.click();
    expect(made.state.timeline).toBe(before);
    expect(made.state.undoLabel).toBeNull();
    made.update();
    expect(made.shown()).toEqual([true, TIP]);
  });

  it('asks for a platform while none is chosen', () => {
    const made = button([SONG], 'off', null);
    expect(made.shown()).toEqual([false, 'Choose a platform in Safe areas first']);
    made.press();
    expect(made.state.undoLabel).toBeNull();
    made.chosen.covered = COVERED;
    made.update();
    expect(made.shown()).toEqual([true, TIP]);
  });

  it('says that there is no room once the elements touch the play', () => {
    const made = button([{ name: 'Tall', from: 1136, to: 1700 }]);
    expect(made.shown()).toEqual([false, 'No room: the elements already touch the gameplay']);
  });

  it('leaves another project as it was', () => {
    const other = button([SONG, COMBO]);
    const before = structuredClone(other.state.project);
    button([SONG, COMBO]).press();
    expect(other.state.project).toEqual(before);
  });
});

describe('the notice', () => {
  const said = (elements: readonly Made[], platforms: PlatformAreas = 'shorts'): string => {
    button(elements, platforms).press();
    return notices().join('|');
  };

  it('names the area of one’s own numbers', () => {
    expect(said([SONG], 'custom')).toBe('Moved 1 clip for the custom area.');
  });

  it('counts what moves with its side though it is off, and names nothing twice', () => {
    expect(
      said([
        SONG,
        { ...SONG, from: 210, to: 240, off: true },
        { name: 'Keys', from: 230, to: 250, locked: true },
        { name: 'Keys', from: 240, to: 250, locked: true },
      ]),
    ).toBe('Moved 2 clips for YouTube Shorts. Keys is locked and stays.');
  });

  it('tells what stays in the covered part', () => {
    const below = [
      { name: 'Error', from: 1200, to: 1300 },
      { name: 'Combo', from: 1340, to: 1560 },
      { name: 'Strain', from: 1660, to: 1720 },
    ];
    expect(said(below)).toBe('Moved 2 clips for YouTube Shorts. Strain stays in the covered part.');
  });

  it('says of one element that it is too tall', () => {
    expect(said([{ name: 'Combo', from: 1200, to: 1700 }])).toBe(
      'Moved 1 clip for YouTube Shorts. ' +
        'The lower element is 36 px too tall for this area: it stops at the gameplay.',
    );
  });

  it.each([
    [
      'one',
      [{ name: 'Combo', from: 1100, to: 1700 }],
      'Combo already touches the gameplay, so what is below the gameplay cannot move up.',
    ],
    [
      'several',
      [
        { name: 'Combo', from: 1100, to: 1700 },
        { name: 'PP', from: 1136, to: 1400 },
        { name: 'Error', from: 1300, to: 1400 },
      ],
      'Combo and PP already touch the gameplay, so what is below the gameplay cannot move up.',
    ],
  ])(
    'says of %s over the play already that it touches it, not how tall it is',
    (_, below, note) => {
      expect(said([SONG, ...below])).toBe(`Moved 1 clip for YouTube Shorts. ${note}`);
    },
  );

  it('says the same of what is above the play', () => {
    expect(said([{ name: 'Song', from: 100, to: 460 }, COMBO])).toBe(
      'Moved 1 clip for YouTube Shorts. ' +
        'Song already touches the gameplay, so what is above the gameplay cannot move down.',
    );
  });

  it('tells how much is lacking, and what reaches into the sides or is locked', () => {
    expect(
      said([
        { name: 'Error', from: 1200, to: 1300, x: 10 },
        { name: 'Combo', from: 1340, to: 1700, x: 50 },
        { name: 'PP', from: 1340, to: 1500, x: 700 },
        { name: 'Keys', from: 1400, to: 1500, locked: true },
        { name: 'Logo', from: 100, to: 150, locked: true },
      ]),
    ).toBe(
      'Moved 3 clips for YouTube Shorts. ' +
        'The lower elements are 36 px too tall for this area: they stop at the gameplay. ' +
        'Error, Combo and PP still reach into the covered side. ' +
        'Keys and Logo are locked and stay.',
    );
    const toast = allOf(FakeElement.body, '.toast')[0]!;
    expect(toast.getAttribute('data-kind')).toBe('warning');
  });
});

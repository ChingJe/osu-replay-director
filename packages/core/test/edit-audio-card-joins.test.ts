import { describe, expect, it } from 'vitest';
import type { EditTimeline, Transition } from '../src/edit/edit-timeline.ts';
import { levelAt, link, schedule, WIDE } from './edit-audio-fixtures.ts';
import {
  audioTrack,
  gameplay,
  playAudio,
  scene,
  song,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';

const near = (value: number, expected: number, digits = 2): void =>
  expect(value).toBeCloseTo(expected, digits);

const crossfade = (
  durationMs: number,
  align: 'card' | 'center' = 'card',
  fadeGameplaySound = false,
): Transition => ({ kind: 'crossfade', durationMs, align, fadeGameplaySound });
const fadeThroughBlack = (
  durationMs: number,
  fadeGameplaySound = false,
  align: 'card' | 'center' = 'card',
): Transition => ({
  kind: 'fade',
  durationMs,
  align,
  fadeGameplaySound,
});

/**
 * A card of 5 s with a song, then 10 s of the play (beatmap 10 000–20 000) with its sound, joined
 * by `opening`; then the results card (5 s, with a song) joined by `ending`.
 */
function whole(opening: Transition | null, ending: Transition | null, inPoint = 10_000) {
  return timeline({
    video: [
      videoTrack('v', [
        scene('card', 0, 5000, { scene: 'beatmapCard' }),
        gameplay('c0', 5000, inPoint, inPoint + 10_000, { transitionIn: opening }),
        scene('end', 15_000, 5000, { scene: 'results', transitionIn: ending }),
      ]),
    ],
    audio: [
      audioTrack('a', [playAudio('s0', 5000, inPoint, inPoint + 10_000)]),
      audioTrack('music', [song('m0', 0, 0, 5000), song('m1', 15_000, 40_000, 5000)]),
    ],
    links: [link('c0', 's0'), link('card', 'm0'), link('end', 'm1')],
  });
}

const gameplaySound = (value: EditTimeline) => schedule(value).gameplay[0]!;
const songs = (value: EditTimeline) => schedule(value).songs;

describe('audioSchedule: the gameplay sound after a card', () => {
  it('starts at the cut with the 20 ms fade when the window is on the card side', () => {
    const sound = gameplaySound(whole(crossfade(800), null));
    expect(sound).toMatchObject({ at: 5000, source: { from: 10_000, rate: 1 } });
    expect(sound.duration).toBe(10_000);
    expect(levelAt(sound.level, 5000)).toBe(0);
    near(levelAt(sound.level, 5010), 0.5);
    expect(levelAt(sound.level, 5020)).toBe(1);
    expect(levelAt(sound.level, 5400)).toBe(1);
  });

  it('is the same sound as with no join at all when the join is a cut', () => {
    const cut = schedule(whole({ kind: 'cut' }, { kind: 'cut' }));
    const none = schedule(whole(null, null));
    expect(cut.gameplay).toStrictEqual(none.gameplay);
  });

  it('rises over the window, starting at the cut, with the gameplay sound faded', () => {
    const sound = gameplaySound(whole(crossfade(800, 'card', true), null));
    expect(sound.at).toBe(5000);
    expect(levelAt(sound.level, 5000)).toBe(0);
    near(levelAt(sound.level, 5400), 0.5);
    expect(levelAt(sound.level, 5800)).toBe(1);
    expect(levelAt(sound.level, 6000)).toBe(1);
  });

  it('borrows the handle of a centred window, starting with the picture', () => {
    const sound = gameplaySound(whole(crossfade(1000, 'center'), null));
    expect(sound).toMatchObject({ at: 4500, source: { from: 9500, rate: 1 } });
    expect(sound.duration).toBe(10_500);
    expect(levelAt(sound.level, 4500)).toBe(0);
    near(levelAt(sound.level, 4510), 0.5);
    expect(levelAt(sound.level, 4520)).toBe(1);
    expect(levelAt(sound.level, 5000)).toBe(1);
  });

  it('rises over the whole centred window with the gameplay sound faded', () => {
    const sound = gameplaySound(whole(crossfade(1000, 'center', true), null));
    expect(sound.at).toBe(4500);
    near(levelAt(sound.level, 4750), 0.25);
    near(levelAt(sound.level, 5000), 0.5);
    near(levelAt(sound.level, 5250), 0.75);
    expect(levelAt(sound.level, 5500)).toBe(1);
  });

  it('starts at the cut when the centred window has no handle to borrow', () => {
    const sound = gameplaySound(whole(crossfade(1000, 'center'), null, 0));
    expect(sound).toMatchObject({ at: 5000, source: { from: 0 } });
    // The fade still takes the whole window, of which only the second half has sound.
    const faded = gameplaySound(whole(crossfade(1000, 'center', true), null, 0));
    near(levelAt(faded.level, 5100), 0.6);
    near(levelAt(faded.level, 5250), 0.75);
  });

  it('borrows only the part of the handle the play has when it is short', () => {
    // 300 ms of play before the clip.
    const sound = gameplaySound(whole(crossfade(1000, 'center'), null, 300));
    expect(sound).toMatchObject({ at: 4700, source: { from: 0 } });
  });

  it('follows a fade through black: no borrowing, the sound rises over the half that shows the play', () => {
    const plain = gameplaySound(whole(fadeThroughBlack(800), null));
    expect(plain.at).toBe(5000);
    expect(levelAt(plain.level, 5100)).toBe(1);
    const faded = gameplaySound(whole(fadeThroughBlack(800, true), null));
    expect(faded.at).toBe(5000);
    near(levelAt(faded.level, 5200), 0.5);
    expect(levelAt(faded.level, 5400)).toBe(1);
  });
});

describe('audioSchedule: the gameplay sound before a card', () => {
  it('ends at the cut with the 20 ms fade when the window is on the card side', () => {
    const sound = gameplaySound(whole(null, crossfade(800)));
    expect(sound.at).toBe(5000);
    expect(sound.duration).toBe(10_000);
    expect(levelAt(sound.level, 14_000)).toBe(1);
    near(levelAt(sound.level, 14_990), 0.5);
    expect(levelAt(sound.level, 15_000)).toBe(0);
  });

  it('falls over the window, ending at the cut, with the gameplay sound faded', () => {
    const sound = gameplaySound(whole(null, crossfade(800, 'card', true)));
    expect(sound.duration).toBe(10_000);
    expect(levelAt(sound.level, 14_200)).toBe(1);
    near(levelAt(sound.level, 14_600), 0.5);
    expect(levelAt(sound.level, 15_000)).toBe(0);
  });

  it('borrows the handle after the clip in a centred window and falls over all of it', () => {
    const sound = gameplaySound(whole(null, crossfade(1000, 'center', true)));
    expect(sound.at).toBe(5000);
    expect(sound.duration).toBe(10_500);
    expect(levelAt(sound.level, 14_500)).toBe(1);
    near(levelAt(sound.level, 15_000), 0.5);
    expect(levelAt(sound.level, 15_500)).toBe(0);
    near(levelAt(sound.level, 15_250), 0.25);
  });

  it('falls over the first half of a fade through black', () => {
    const sound = gameplaySound(whole(null, fadeThroughBlack(800, true)));
    expect(levelAt(sound.level, 14_500)).toBe(1);
    near(levelAt(sound.level, 14_800), 0.5);
    expect(levelAt(sound.level, 15_000)).toBe(0);
  });
});

describe('audioSchedule: the music of a card', () => {
  it('falls over the window on the card where the card fades out to the play', () => {
    const [intro] = songs(whole(crossfade(800), null));
    expect(levelAt(intro!.level, 4000)).toBe(1);
    expect(levelAt(intro!.level, 4200)).toBe(1);
    near(levelAt(intro!.level, 4600), 0.5);
    expect(levelAt(intro!.level, 5000)).toBe(0);
  });

  it('rises over the window on the card where the card fades in from the play', () => {
    const [, results] = songs(whole(null, crossfade(800)));
    expect(levelAt(results!.level, 15_000)).toBe(0);
    near(levelAt(results!.level, 15_400), 0.5);
    expect(levelAt(results!.level, 15_800)).toBe(1);
    expect(levelAt(results!.level, 17_000)).toBe(1);
  });

  it('takes only the card half of a centred window', () => {
    const [intro] = songs(whole(crossfade(1000, 'center'), null));
    expect(levelAt(intro!.level, 4500)).toBe(1);
    near(levelAt(intro!.level, 4750), 0.5);
    const [, results] = songs(whole(null, crossfade(1000, 'center')));
    near(levelAt(results!.level, 15_250), 0.5);
    expect(levelAt(results!.level, 15_500)).toBe(1);
  });

  it('follows a fade through black on the half that shows the card', () => {
    const [intro] = songs(whole(fadeThroughBlack(800), null));
    near(levelAt(intro!.level, 4400), 0.5);
    expect(levelAt(intro!.level, 4600)).toBe(0);
    expect(levelAt(intro!.level, 4900)).toBe(0);
    const [, results] = songs(whole(null, fadeThroughBlack(800)));
    expect(levelAt(results!.level, 15_200)).toBe(0);
    near(levelAt(results!.level, 15_600), 0.5);
    expect(levelAt(results!.level, 15_800)).toBe(1);
  });

  it('is not faded when the join is a cut', () => {
    const [intro, results] = songs(whole({ kind: 'cut' }, { kind: 'cut' }));
    expect(levelAt(intro!.level, 4999)).toBe(1);
    expect(levelAt(results!.level, 15_001)).toBe(1);
  });

  it('is not faded by a join between two cards', () => {
    const value = timeline({
      video: [
        videoTrack('v', [
          scene('a', 0, 3000, { scene: 'playerCard' }),
          scene('b', 3000, 3000, { scene: 'beatmapCard', transitionIn: crossfade(800, 'center') }),
        ]),
      ],
      audio: [audioTrack('music', [song('ma', 0, 0, 3000), song('mb', 3000, 3000, 3000)])],
      links: [link('a', 'ma'), link('b', 'mb')],
    });
    const [a, b] = schedule(value, {}, WIDE).songs;
    expect(levelAt(a!.level, 2900)).toBe(1);
    expect(levelAt(b!.level, 3100)).toBe(1);
  });
});

describe('audioSchedule: a fade through black centred on the cut', () => {
  it('starts the sound at the cut: nothing of the handle shows, so none is borrowed', () => {
    const plain = gameplaySound(whole(fadeThroughBlack(800, false, 'center'), null));
    expect(plain).toMatchObject({ at: 5000, source: { from: 10_000 } });
    expect(levelAt(plain.level, 5100)).toBe(1);
    // With the gameplay sound faded it rises over the half that shows the play, from the cut.
    const faded = gameplaySound(whole(fadeThroughBlack(800, true, 'center'), null));
    expect(faded.at).toBe(5000);
    near(levelAt(faded.level, 5200), 0.5);
    expect(levelAt(faded.level, 5400)).toBe(1);
  });

  it('ends the sound at the cut, falling over the half that shows the play', () => {
    const plain = gameplaySound(whole(null, fadeThroughBlack(800, false, 'center')));
    expect(plain.duration).toBe(10_000);
    expect(levelAt(plain.level, 14_900)).toBe(1);
    const faded = gameplaySound(whole(null, fadeThroughBlack(800, true, 'center')));
    expect(faded.duration).toBe(10_000);
    expect(levelAt(faded.level, 14_600)).toBe(1);
    near(levelAt(faded.level, 14_800), 0.5);
    expect(levelAt(faded.level, 15_000)).toBe(0);
  });

  it('fades the music of the card over its half of the window', () => {
    const [intro] = songs(whole(fadeThroughBlack(800, false, 'center'), null));
    expect(levelAt(intro!.level, 4600)).toBe(1);
    near(levelAt(intro!.level, 4800), 0.5);
    expect(levelAt(intro!.level, 5000)).toBe(0);
    const [, results] = songs(whole(null, fadeThroughBlack(800, false, 'center')));
    expect(levelAt(results!.level, 15_000)).toBe(0);
    near(levelAt(results!.level, 15_200), 0.5);
    expect(levelAt(results!.level, 15_400)).toBe(1);
  });
});

describe('audioSchedule: a window the card is too short for', () => {
  /** A card of `cardMs` with a song, then the play (beatmap 10 000–20 000) joined by `transition`. */
  function shortCard(cardMs: number, transition: Transition) {
    return timeline({
      video: [
        videoTrack('v', [
          scene('card', 0, cardMs, { scene: 'beatmapCard' }),
          gameplay('c0', cardMs, 10_000, 20_000, { transitionIn: transition }),
        ]),
      ],
      audio: [
        audioTrack('a', [playAudio('s0', cardMs, 10_000, 20_000)]),
        audioTrack('music', [song('m0', 0, 0, cardMs)]),
      ],
      links: [link('c0', 's0'), link('card', 'm0')],
    });
  }

  it('follows the window as shortened on the card’s side', () => {
    // 800 ms asked for, 300 ms of card: the window is [0, 300).
    const value = shortCard(300, crossfade(800, 'card', true));
    const sound = gameplaySound(value);
    expect(sound.at).toBe(300);
    expect(levelAt(sound.level, 300)).toBe(0);
    near(levelAt(sound.level, 450), 0.5);
    expect(levelAt(sound.level, 600)).toBe(1);
    const [music] = songs(value);
    expect(levelAt(music!.level, 0)).toBe(1);
    near(levelAt(music!.level, 150), 0.5);
    expect(levelAt(music!.level, 300)).toBe(0);
  });

  it('follows the window as shortened when centred, borrowing the shortened handle', () => {
    // 800 ms asked for, 300 ms of card: 300 ms is all that lies on the card, so the window is
    // [0, 600) and the handle 300 ms.
    const value = shortCard(300, crossfade(800, 'center', true));
    const sound = gameplaySound(value);
    expect(sound).toMatchObject({ at: 0, source: { from: 9700 } });
    near(levelAt(sound.level, 150), 0.25);
    near(levelAt(sound.level, 300), 0.5);
    expect(levelAt(sound.level, 600)).toBe(1);
    const [music] = songs(value);
    near(levelAt(music!.level, 150), 0.5);
    expect(levelAt(music!.level, 300)).toBe(0);
  });
});

describe('audioSchedule: a centred window at the end of the play', () => {
  it('borrows only the sound the play has after the clip', () => {
    // The clip ends 200 ms before the play does: of the 500 ms handle, 200 ms has sound.
    const sound = gameplaySound(whole(null, crossfade(1000, 'center'), 89_800));
    expect(sound.at).toBe(5000);
    expect(sound.duration).toBe(10_200);
    expect(levelAt(sound.level, 15_000)).toBeGreaterThan(0.5);
    expect(levelAt(sound.level, 15_200)).toBe(0);
  });

  it('borrows nothing where the clip ends at the end of the play', () => {
    const sound = gameplaySound(whole(null, crossfade(1000, 'center'), 90_000));
    expect(sound.duration).toBe(10_000);
    expect(levelAt(sound.level, 15_000)).toBe(0);
  });
});

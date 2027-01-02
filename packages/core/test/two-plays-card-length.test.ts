import { describe, expect, it } from 'vitest';
import { firstLooksOf } from '../src/edit/card-look.ts';
import { withOpponent } from '../src/edit/change-opponent.ts';
import { clipEnd, clipPlaces } from '../src/edit/clips.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { playOf } from '../src/edit/plays.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { builtinLayoutPresetById } from '../src/layout-presets/builtin-two-plays-presets.ts';
import { facts } from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';

const CARDS = firstLooksOf(builtinLayoutPresetById('builtin:arc-of-two')!.parts.scenes);
const play = (start: number, end: number): PlayFacts => facts({ start, end });
const WHOLE = play(1000, 61_000);
const SHORT = play(1000, 31_000);
const PLAYED: readonly string[] = ['playfield', 'gameplayAudio', 'fail'];

/** A new video of two plays, with the clips of the second play moved `delta` ms. */
function setApart(first: PlayFacts, other: PlayFacts, delta: number): EditTimeline {
  const made = newVideo(first, other, { cards: CARDS });
  const clips = [...clipPlaces(made).values()]
    .map(({ clip }) => clip)
    .filter((clip) => playOf(clip) === 2)
    .filter(
      (clip) => PLAYED.includes(clip.kind) || (clip.kind === 'element' && clip.replay !== null),
    )
    .map(({ id }) => id);
  const moved = applyEdit(
    made,
    { op: 'move', clips, delta, alone: false },
    { ...CTX, facts: twoPlays(first, other) },
  );
  if (!moved.ok) throw new Error(moved.reason);
  return moved.timeline;
}

const lengthOf = (value: EditTimeline): number => {
  const { clip } = clipPlaces(value).get('results')!;
  return clipEnd(clip, value.clockRate) - clip.start;
};

describe('the results card of two plays set apart, when a replay changes', () => {
  it.each([
    ['the second ends sooner', [WHOLE, WHOLE], [WHOLE, SHORT]],
    ['the first ends sooner', [WHOLE, WHOLE], [SHORT, WHOLE]],
    ['the second starts later', [WHOLE, WHOLE], [WHOLE, play(3000, 61_000)]],
    ['the second lasts longer', [WHOLE, SHORT], [WHOLE, WHOLE]],
  ] as const)('keeps its length: %s', (_, [first, was], [firstNow, now]) => {
    for (const delta of [100, 1000, -1000]) {
      const value = setApart(first, was, delta);
      expect(lengthOf(value)).toBe(9000);
      const fitted = fitTimelineToPlay(value, twoPlays(firstNow, now));
      expect(lengthOf(fitted), `${delta} ms apart`).toBe(9000);
      const other = withOpponent(value, {
        replay: { kind: 'replay', hash: 'c'.repeat(32) },
        facts: { was: twoPlays(first, was), now: twoPlays(firstNow, now) },
        names: { was: ['Made Up', 'Invented'], now: ['Made Up', 'Someone Else'] },
        rules: DEFAULT_TIMELINE_RULES,
        files: { styles: CTX.styles, mediaLengths: new Map() },
      });
      expect(lengthOf(other), `another opponent ${delta} ms apart`).toBe(9000);
    }
  });
});

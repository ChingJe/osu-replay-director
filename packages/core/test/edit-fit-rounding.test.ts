/**
 * A time line fitted to a play at another speed, or cut to another extent, stays one a project can
 * be opened with, whatever the sums of its times come to in the last bit.
 */
import { expect, it } from 'vitest';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import { firstProblem } from '../src/field-checks.ts';
import { random } from '../../../test-support/random.ts';
import {
  audioTrack,
  CLIP_FILE,
  element,
  facts,
  gameplay,
  media,
  playAudio,
  scene,
  song,
  timeline,
  videoTrack,
} from './edit-fixtures.ts';
import { CTX } from './edit-ops-fixtures.ts';

const problemOf = (value: EditTimeline): string | null =>
  firstProblem(() =>
    checkEditTimeline(value, 'timeline', { looks: 'stored', assets: [CLIP_FILE] }),
  );

const RATES = Array.from({ length: 151 }, (_, index) => (50 + index) / 100);

it('keeps a clip of the shortest length long enough at every speed, wherever it starts', () => {
  const problems: string[] = [];
  for (const clockRate of RATES) {
    for (let place = 0; place < 40; place++) {
      const inPoint = 1000 + place * 1013.7;
      const from = timeline({
        video: [
          videoTrack('playfield', [gameplay('g', 0, 1000, 61_000)]),
          videoTrack('hud', [element('e', 'combo', inPoint - 1000, 100, { replay: { inPoint } })]),
          videoTrack('over', [element('t', 'text', inPoint - 1000, 100)]),
        ],
        audio: [audioTrack('voice', [media('m', inPoint - 1000, 100)])],
      });
      const problem = problemOf(fitTimelineToPlay(from, facts({ clockRate })));
      if (problem !== null) problems.push(`${clockRate}× at ${inPoint}: ${problem}`);
    }
  }
  expect(problems.slice(0, 5)).toEqual([]);
});

it('stays sound through random cuts, moves, speeds and extents', () => {
  const frame = 1000 / 60;
  const problems: string[] = [];
  let fits = 0;
  for (let seed = 1; seed <= 120; seed++) {
    const next = random(seed);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let clockRate = pick([1, 1.1, 1.36, 0.75, 1.5]);
    const length = 60_000 / clockRate;
    let now = timeline({
      clockRate,
      video: [
        videoTrack('cards', [scene('card', 0, 5000), scene('end', 5000 + length, 4000)]),
        videoTrack('playfield', [gameplay('g', 5000, 1000, 61_000)]),
        videoTrack('hud', [element('e', 'combo', 5000, length, { replay: { inPoint: 1000 } })]),
        videoTrack('over', [element('t', 'text', 7000, 9000)]),
      ],
      audio: [
        audioTrack('game', [playAudio('a', 5000, 1000, 61_000)]),
        audioTrack('music', [song('s', 0, 30_000, 5000)]),
        audioTrack('voice', [media('m', 20_000, 9000)]),
      ],
    });
    for (let step = 0; step < 12; step++) {
      const clip = pick([
        ...now.video.flatMap((track) => track.clips),
        ...now.audio.flatMap((track) => track.clips),
      ]);
      const clips = [clip.id];
      const at = clip.start + pick([6, 7, 30, 60, 61, 90]) * frame;
      const edit = pick([
        { op: 'splitAll', at } as const,
        { op: 'split', clips, at, alone: false } as const,
        { op: 'trim', clips, edge: 'end', to: at, alone: false } as const,
        { op: 'rippleDelete', clips, alone: false } as const,
        { op: 'move', clips, delta: -clip.start, alone: false } as const,
      ]);
      const context = { ...CTX, frameMs: frame, facts: facts({ clockRate }) };
      const edited = applyEdit(now, edit, context);
      const made = edited.ok ? edited.timeline : now;
      if (made.video.every((track) => track.clips.length === 0)) break;
      now = made;
      if (step % 3 !== 2) continue;
      clockRate = pick(RATES);
      const start = pick([1000, 1033.7, 12_000]);
      const end = pick([61_000, 40_000.3]);
      now = fitTimelineToPlay(now, facts({ clockRate, start, end }));
      fits++;
      const problem = problemOf(now);
      if (problem !== null) {
        problems.push(`seed ${seed}, step ${step}, ${clockRate}×: ${problem}`);
        break;
      }
    }
  }
  expect(problems.slice(0, 5)).toEqual([]);
  expect(fits).toBeGreaterThan(200);
});

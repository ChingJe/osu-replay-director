import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs } from '../src/prefs/prefs-split.ts';
import type { TutorialPrefs } from '../src/prefs/tutorial-prefs.ts';
import { FIRST_VIDEO } from '../src/tutorial/first-video.ts';
import { openable, stoppedAt, toKeep } from '../src/tutorial/tour-state.ts';
import type { StepStart } from '../src/tutorial/tour-state.ts';
import type { Tour } from '../src/tutorial/tour.ts';
import { TOURS } from '../src/tutorial/tours.ts';
import { VERTICAL_SHORT } from '../src/tutorial/vertical-short.ts';

const PLAYBACK = {
  setId: 'imported:a',
  filename: 'a.osu',
  title: 'A',
  beatmapMd5: '0'.repeat(32),
  replay: null,
};
const PICK = { step: 'pick', place: null, layout: null };
const STUDIO = {
  step: 'studio',
  place: { screen: 'playback', playback: PLAYBACK },
  layout: { id: 'builtin:arc', name: 'Arc' },
};

const readBack = (tutorials: TutorialPrefs): TutorialPrefs => {
  const { portable, machine } = changedHalves({ ...DEFAULT_PREFS, tutorials });
  expect(portable).toEqual({});
  return parsePrefs(joinPrefs(portable, machine)).tutorials;
};

it('keeps what was done and where one stopped in the settings of this computer', () => {
  for (const tutorials of [
    { offer: true, tours: {} },
    { offer: false, tours: { first: 'done', other: { starts: [PICK, STUDIO] } } },
  ] as const)
    expect(readBack(tutorials)).toEqual(tutorials);
  expect(changedHalves(DEFAULT_PREFS).machine).toEqual({});
});

it('takes settings without them, or with something else there, as nothing done and nothing offered', () => {
  for (const stored of [undefined, null, 'done', [], { offer: 1, tours: { first: 'half' } }])
    expect(parsePrefs({ tutorials: stored }).tutorials).toEqual({ offer: false, tours: {} });
});

it('goes on only from steps of the tutorial in places that can be opened', () => {
  expect(stoppedAt(FIRST_VIDEO, { starts: [PICK, STUDIO] })).toEqual([PICK, STUDIO]);
  expect(stoppedAt(FIRST_VIDEO, 'done')).toEqual([]);
  expect(stoppedAt(FIRST_VIDEO, undefined)).toEqual([]);
  for (const broken of [
    null,
    { ...STUDIO, step: 'a step of a later version' },
    { ...STUDIO, layout: 'builtin:arc' },
    { ...STUDIO, place: { screen: 'playback', playback: { ...PLAYBACK, setId: undefined } } },
    { ...STUDIO, place: { screen: 'elsewhere' } },
  ])
    expect(stoppedAt(FIRST_VIDEO, { starts: [PICK, broken] })).toEqual([]);
});

/** A step begun in the studio, with a project whose JSON is `size` characters or so. */
const inStudio = (step: string, size = 10, more: object = {}): StepStart =>
  ({
    step,
    place: {
      screen: 'playback',
      playback: PLAYBACK,
      studio: {
        format: 2,
        panels: {},
        meta: { name: 'A' },
        project: { text: 'x'.repeat(size) },
        ...more,
      },
    },
    layout: null,
  }) as unknown as StepStart;

describe('a tutorial that opens in the studio', () => {
  it('keeps the step it stopped at alone, with its project', () => {
    const last = inStudio('platform');
    const kept = toKeep(VERTICAL_SHORT, [inStudio('shape'), inStudio('areas'), last])!;
    expect(kept).toEqual([JSON.stringify(last)]);
    expect(stoppedAt(VERTICAL_SHORT, { starts: kept })).toEqual([last]);
    expect(toKeep(FIRST_VIDEO, [PICK, STUDIO] as StepStart[])).toEqual([PICK, STUDIO]);
  });

  it('keeps nothing of a project that is too large, nor reads one', () => {
    const large = inStudio('platform', 64 * 1024);
    expect(toKeep(VERTICAL_SHORT, [large])).toBeNull();
    expect(stoppedAt(VERTICAL_SHORT, { starts: [JSON.stringify(large)] })).toEqual([]);
    // Three bytes each in the file.
    expect(
      toKeep(VERTICAL_SHORT, [inStudio('platform', 10, { meta: { name: '譜'.repeat(22_000) } })]),
    ).toBeNull();
  });

  it('leaves half of the room of the settings with every one of them stopped close to its limit', () => {
    const clips = Array.from({ length: 1120 }, (_, i) => ({
      id: `clip-${i}`,
      start: i,
      end: i + 1,
      props: { x: 0 },
    }));
    const tours = TOURS.filter(({ opens }) => opens !== 'library').map((tour) => {
      const starts = toKeep(tour, [inStudio(tour.steps[1]!.id, 0, { project: { clips } })])!;
      expect((starts[0] as string).length).toBeGreaterThan(60 * 1024);
      return [tour.id, { starts }] as const;
    });
    expect(tours).toHaveLength(4);
    const { machine } = changedHalves({
      ...DEFAULT_PREFS,
      tutorials: { offer: false, tours: Object.fromEntries(tours) },
    });
    expect(Buffer.byteLength(JSON.stringify(machine, null, 2))).toBeLessThan(512 * 1024);
  });

  it('starts from the beginning when the project cannot be read, and loses no other setting', () => {
    const PLAIN = { step: 'platform', place: { screen: 'playback', playback: PLAYBACK } };
    for (const broken of [
      { ...PLAIN, layout: null },
      inStudio('platform', 10, { format: 3 }),
      inStudio('platform', 10, { project: 'text' }),
      inStudio('platform', 10, { meta: null }),
      'not JSON',
    ].map((one) => (typeof one === 'string' ? one : JSON.stringify(one)))) {
      expect(stoppedAt(VERTICAL_SHORT, { starts: [broken] })).toEqual([]);
      const volume = { ...DEFAULT_PREFS.volume, master: 25 };
      const { portable, machine } = changedHalves({
        ...DEFAULT_PREFS,
        volume,
        tutorials: { offer: false, tours: { vertical: { starts: [broken] }, first: 'done' } },
      });
      const read = parsePrefs(joinPrefs(portable, machine));
      expect(read.volume).toEqual(volume);
      expect(read.tutorials.tours.first).toBe('done');
    }
  });

  it('opens anew at the step before one that needs the undo history', () => {
    const tour = {
      ...VERTICAL_SHORT,
      steps: VERTICAL_SHORT.steps.map((step) =>
        step.id === 'platform' ? { ...step, needsHistory: true } : step,
      ),
    } as Tour;
    const starts = ['shape', 'areas', 'platform'].map((step) => inStudio(step));
    expect(openable(tour, starts)).toEqual(starts.slice(0, 2));
    expect(openable(tour, starts.slice(2))).toEqual([]);
  });
});

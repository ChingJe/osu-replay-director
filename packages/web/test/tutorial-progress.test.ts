import { expect, it } from 'vitest';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs } from '../src/prefs/prefs-split.ts';
import type { TutorialPrefs } from '../src/prefs/tutorial-prefs.ts';
import { FIRST_VIDEO } from '../src/tutorial/first-video.ts';
import { stoppedAt } from '../src/tutorial/tour-state.ts';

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

// What a play gives the trigger groups of a storyboard. The samples are worked out from osu!lazer
// (MIT license; see THIRD_PARTY_NOTICES.md): `ConvertHitObjectParser.convertSoundType` makes a
// `hitnormal` sample in the normal bank, and a `hitfinish`, `hitwhistle` and `hitclap` sample in
// the addition bank for each flag set, each with the custom sample number as its suffix from 2 on;
// `Slider.UpdateNestedSamples` gives a tick the slider's normal sample under the name
// `slidertick`, a head, repeat and the end the samples of their own node; `Spinner` gives a bonus
// tick a `spinnerbonus` sample of the spinner's bank. `StoryboardTriggerController.bindHitObjectHit`
// fires for a result that is a hit and `IsScorable` (not `IgnoreHit`).
import { describe, expect, it } from 'vitest';
import { createGame, framesFromInputs, generateAutoInputs, recordPlay } from '@ord/core';
import type { GameEvent } from '@ord/core';
import { triggerEventsOf } from '../src/playback/trigger-events.ts';
import { CIRCLE, SLIDER, SPINNER, makeMap } from './play-helpers.ts';

const names = (samples: readonly { name: string }[]) => samples.map((sample) => sample.name).sort();

describe('the hit sounds of a play', () => {
  const beatmap = makeMap([CIRCLE, SLIDER, SPINNER]);
  const { events } = recordPlay(createGame(beatmap), framesFromInputs(generateAutoInputs(beatmap)));
  const { sounds } = triggerEventsOf(events, beatmap);

  it('gives a circle its normal sample and the addition its flags name', () => {
    // the circle has the clap flag (8); the timing point gives the normal bank, no number
    const first = sounds[0]!;
    expect(first.samples).toEqual([
      { name: 'hitnormal', bank: 'normal', suffix: null },
      { name: 'hitclap', bank: 'normal', suffix: null },
    ]);
  });

  it('gives each slider node the samples of its own flags, a tick the tick sample', () => {
    // the nodes have whistle (2), clap (8), finish (4), whistle and clap (10); three ticks
    const ofSlider = sounds.filter((sound) => sound.time >= 2000 && sound.time < 6000);
    const kinds = ofSlider.map((sound) => names(sound.samples).join('+'));
    expect(kinds.filter((kind) => kind === 'hitnormal+hitwhistle')).toHaveLength(1);
    expect(kinds.filter((kind) => kind === 'hitclap+hitnormal')).toHaveLength(1);
    expect(kinds.filter((kind) => kind === 'hitfinish+hitnormal')).toHaveLength(1);
    expect(kinds.filter((kind) => kind === 'hitclap+hitnormal+hitwhistle')).toHaveLength(1);
    expect(kinds.filter((kind) => kind === 'slidertick')).toHaveLength(3);
    expect(ofSlider).toHaveLength(7);
  });

  it('is in time order', () => {
    expect(sounds.map((sound) => sound.time)).toEqual(
      [...sounds.map((sound) => sound.time)].sort((a, b) => a - b),
    );
  });

  it("gives a spinner bonus rotation a spinnerbonus sample of the spinner's bank", () => {
    const bonus = sounds.filter((sound) => sound.samples[0]!.name === 'spinnerbonus');
    expect(bonus.length).toBeGreaterThan(0);
    for (const sound of bonus) {
      expect(sound.samples).toEqual([{ name: 'spinnerbonus', bank: 'normal', suffix: null }]);
    }
  });
});

describe('the banks and the number of a hit sound', () => {
  it('puts the normal bank on the normal sample, the addition bank on the additions, the number as suffix', () => {
    // flags 10 = whistle + clap; banks soft (2) and drum (3); custom number 4
    const beatmap = makeMap(['100,100,1000,1,10,2:3:4:80:']);
    const { events } = recordPlay(
      createGame(beatmap),
      framesFromInputs(generateAutoInputs(beatmap)),
    );
    expect(triggerEventsOf(events, beatmap).sounds[0]!.samples).toEqual([
      { name: 'hitnormal', bank: 'soft', suffix: '4' },
      { name: 'hitwhistle', bank: 'drum', suffix: '4' },
      { name: 'hitclap', bank: 'drum', suffix: '4' },
    ]);
  });

  it("gives no suffix for number 1 (the beatmap's own file without a number)", () => {
    const beatmap = makeMap(['100,100,1000,1,0,1:1:1:80:']);
    const { events } = recordPlay(
      createGame(beatmap),
      framesFromInputs(generateAutoInputs(beatmap)),
    );
    expect(triggerEventsOf(events, beatmap).sounds[0]!.samples).toEqual([
      { name: 'hitnormal', bank: 'normal', suffix: null },
    ]);
  });
});

describe('the hits that count', () => {
  const beatmap = makeMap([CIRCLE]);
  const at = (time: number, result: unknown): GameEvent =>
    ({ type: 'judgement', time, objectIndex: 0, objectKind: 'circle', result }) as GameEvent;

  it('takes hits and leaves misses and ignored results out', () => {
    const { hits } = triggerEventsOf(
      [
        at(10, 300),
        at(20, 0),
        at(30, 'ignoreHit'),
        at(40, 'ignoreMiss'),
        at(50, 'largeTickMiss'),
        at(60, 'largeTickHit'),
        at(70, 'sliderTailHit'),
        at(80, 50),
      ],
      beatmap,
    );
    expect(hits).toEqual([10, 60, 70, 80]);
  });

  it('counts a spinner rotation once per whole turn', () => {
    const spin = (time: number, spins: number): GameEvent =>
      ({ type: 'spinnerSpin', time, objectIndex: 0, spins, bonus: false }) as GameEvent;
    const { hits } = triggerEventsOf(
      [spin(10, 0.5), spin(20, 1), spin(30, 1.5), spin(40, 2)],
      beatmap,
    );
    expect(hits).toEqual([20, 40]);
  });

  it('puts them in time order', () => {
    expect(triggerEventsOf([at(30, 300), at(10, 300), at(20, 300)], beatmap).hits).toEqual([
      10, 20, 30,
    ]);
  });
});

/**
 * What a play did that the trigger groups of a storyboard wait for, worked out from the engine's
 * events with the same sounds the player plays (`soundActionFor`): the hit sounds, as the samples
 * osu!lazer says a hit object plays (the normal sample of the sample set, the additions the
 * object has in the addition set, the custom sample number as the suffix of each), and the hits
 * that count for score. The rules for which events those are follow osu!lazer's
 * `DrawableHitObject` and `StoryboardTriggerController` (MIT license; see THIRD_PARTY_NOTICES.md).
 */

import { HitSoundFlags, SampleSet, isHit } from '@ord/core';
import type { GameEvent, HitSoundInfo, PlayTriggerEvents, ProcessedBeatmap } from '@ord/core';
import type { PlayedSample, PlayedSound } from '@ord/core';
import { soundActionFor } from './sounds.ts';

const BANKS: Readonly<Record<number, string>> = {
  [SampleSet.Normal]: 'normal',
  [SampleSet.Soft]: 'soft',
  [SampleSet.Drum]: 'drum',
};

/** The custom sample number as osu!lazer writes it: from 2 on, as the suffix. */
function suffixOf(info: HitSoundInfo): string | null {
  return info.index >= 2 ? String(info.index) : null;
}

/**
 * The samples a hit object plays for a hit sound: the normal one always (a sample file the object
 * names stands in the normal bank), and each addition the flags ask for.
 */
function samplesOf(info: HitSoundInfo): PlayedSample[] {
  const suffix = suffixOf(info);
  const addition = BANKS[info.additionSet]!;
  const samples: PlayedSample[] = [
    info.filename === ''
      ? { name: 'hitnormal', bank: BANKS[info.normalSet]!, suffix }
      : { name: 'hitnormal', bank: 'normal', suffix: null },
  ];
  if (info.hitSound & HitSoundFlags.Finish)
    samples.push({ name: 'hitfinish', bank: addition, suffix });
  if (info.hitSound & HitSoundFlags.Whistle) {
    samples.push({ name: 'hitwhistle', bank: addition, suffix });
  }
  if (info.hitSound & HitSoundFlags.Clap) samples.push({ name: 'hitclap', bank: addition, suffix });
  return samples;
}

/** The samples the sound of `event` is made of; null when it plays none a trigger can hear. */
function soundOf(event: GameEvent, beatmap: ProcessedBeatmap): PlayedSample[] | null {
  const action = soundActionFor(event, beatmap);
  if (action === null) return null;
  switch (action.type) {
    case 'hit':
      return samplesOf(action.info);
    case 'tick': {
      // The tick plays the slider's normal sample under another name.
      const normal = samplesOf(action.info)[0]!;
      return [{ ...normal, name: 'slidertick' }];
    }
    case 'skin': {
      // A bonus rotation of a spinner: a sample of the spinner's own bank.
      if (action.name !== 'spinnerbonus' || event.type !== 'spinnerSpin') return null;
      const object = beatmap.hitObjects[event.objectIndex];
      if (object === undefined) return null;
      const normal = samplesOf(object.hitSound)[0]!;
      return [{ ...normal, name: 'spinnerbonus' }];
    }
  }
}

/**
 * Whether the event is a hit that counts for score, as `HitObjectHit` waits for: a result that is
 * a hit and is not one of the ignored ones (a lazer slider's body). A spinner's rotation counts
 * once per whole turn, as its tick does.
 */
function countsAsHit(event: GameEvent): boolean {
  switch (event.type) {
    case 'judgement':
    case 'sliderPoint':
      return isHit(event.result) && event.result !== 'ignoreHit';
    case 'spinnerSpin':
      return Number.isInteger(event.spins);
    default:
      return false;
  }
}

/** The events of a play a storyboard's trigger groups wait for, in time order. */
export function triggerEventsOf(
  events: readonly GameEvent[],
  beatmap: ProcessedBeatmap,
): PlayTriggerEvents {
  const hits: number[] = [];
  const sounds: PlayedSound[] = [];
  for (const event of events) {
    const samples = soundOf(event, beatmap);
    if (samples !== null) sounds.push({ time: event.time, samples });
    if (countsAsHit(event)) hits.push(event.time);
  }
  // Both sorts are stable: events of one time keep the order the engine reported them in.
  return {
    hits: hits.sort((a, b) => a - b),
    sounds: sounds.sort((a, b) => a.time - b.time),
  };
}

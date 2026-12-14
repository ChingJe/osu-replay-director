// Expected values are worked out from osu!lazer's `StoryboardTriggerController` (MIT license; see
// THIRD_PARTY_NOTICES.md), the `HitSampleTriggerDefinition` in it:
//   pattern   (?i)^HitSound(bank1)?(bank2)?(name)?(suffix\d+)?$, banks All|Normal|Soft|Drum,
//             names Whistle|Clap|Finish; the name is mapped to hitwhistle/hitclap/hitfinish
//   bank1IsAddition = bank1 != null && bank2 == null && name != null
//   NormalBank = bank1IsAddition ? bank2 : bank1, AdditionBank = bank1IsAddition ? bank1 : bank2,
//   with `All` mapped to no filter (null)
//   Matches(samples): a hitnormal sample must be in NormalBank when it is set; an other sample
//   named AdditionName sets foundAddition, one in AdditionBank sets additionBankCorrect; a Suffix
//   must equal (ignoring case) the suffix of every sample, a sample without one fails it.
import { describe, expect, it } from 'vitest';
import { soundMatches, triggerEventOf } from '../src/storyboard/trigger-names.ts';
import type { HitSoundTrigger, PlayedSample } from '../src/storyboard/trigger-names.ts';

function sound(name: string): HitSoundTrigger {
  const event = triggerEventOf(name);
  if (event === null || event.kind !== 'sound') throw new Error(`${name} is not a hit sound`);
  return event.sound;
}

const normal = (bank: string, suffix: string | null = null): PlayedSample => ({
  name: 'hitnormal',
  bank,
  suffix,
});
const addition = (name: string, bank: string, suffix: string | null = null): PlayedSample => ({
  name: `hit${name}`,
  bank,
  suffix,
});

describe('the event a trigger name waits for', () => {
  it('knows Passing, Failing and HitObjectHit by their exact names', () => {
    expect(triggerEventOf('Passing')).toEqual({ kind: 'passing' });
    expect(triggerEventOf('Failing')).toEqual({ kind: 'failing' });
    expect(triggerEventOf('HitObjectHit')).toEqual({ kind: 'hit' });
    // the controller's switch compares the strings as they are
    expect(triggerEventOf('passing')).toBeNull();
    expect(triggerEventOf('hitobjecthit')).toBeNull();
    expect(triggerEventOf('Passing ')).toBeNull();
  });

  it('reads a bare HitSound as no filter at all', () => {
    expect(sound('HitSound')).toEqual({
      normalBank: null,
      additionBank: null,
      additionName: null,
      suffix: null,
    });
  });

  it('takes one bank in front of an addition as the addition bank', () => {
    // bank1 = Soft, bank2 = none, name = Clap: bank1IsAddition
    expect(sound('HitSoundSoftClap')).toEqual({
      normalBank: null,
      additionBank: 'soft',
      additionName: 'hitclap',
      suffix: null,
    });
  });

  it('takes two banks as the normal bank and then the addition bank', () => {
    // bank1 = Soft, bank2 = Normal: not an addition bank without the other
    expect(sound('HitSoundSoftNormalClap')).toEqual({
      normalBank: 'soft',
      additionBank: 'normal',
      additionName: 'hitclap',
      suffix: null,
    });
    // no name: bank1IsAddition is false, the first bank is the normal bank
    expect(sound('HitSoundDrum')).toMatchObject({ normalBank: 'drum', additionBank: null });
  });

  it('reads All as no filter, and the number after the name as the suffix', () => {
    // bank1 = All: set, so with a name it is the addition bank, mapped to null (no filter)
    expect(sound('HitSoundAllWhistle')).toEqual({
      normalBank: null,
      additionBank: null,
      additionName: 'hitwhistle',
      suffix: null,
    });
    // bank1 = All, bank2 = Soft, no name: normal bank All = null, addition bank Soft
    expect(sound('HitSoundAllSoft')).toMatchObject({ normalBank: null, additionBank: 'soft' });
    expect(sound('HitSoundFinish12')).toMatchObject({ additionName: 'hitfinish', suffix: '12' });
  });

  it('ignores the case of a hit sound name', () => {
    expect(sound('hitsoundsoftclap')).toEqual(sound('HitSoundSoftClap'));
    expect(sound('HITSOUNDDRUM3')).toMatchObject({ normalBank: 'drum', suffix: '3' });
  });

  it('never fires for a name that is none', () => {
    for (const name of ['', 'HitSoundFoo', 'HitSoundClap2x', 'HitSounds', 'Foo', 'HitSound Clap']) {
      expect(triggerEventOf(name)).toBeNull();
    }
  });
});

describe('the sounds a hit sound trigger matches', () => {
  it('needs the addition it names among the samples', () => {
    expect(
      soundMatches(sound('HitSoundClap'), [normal('normal'), addition('clap', 'normal')]),
    ).toBe(true);
    expect(soundMatches(sound('HitSoundClap'), [normal('normal')])).toBe(false);
    expect(
      soundMatches(sound('HitSoundClap'), [normal('normal'), addition('whistle', 'normal')]),
    ).toBe(false);
  });

  it('matches every sound for a bare HitSound, a slider tick included', () => {
    expect(soundMatches(sound('HitSound'), [normal('drum')])).toBe(true);
    // a tick is an addition-branch sample (its name is not hitnormal) and nothing asks for more
    expect(
      soundMatches(sound('HitSound'), [{ name: 'slidertick', bank: 'soft', suffix: null }]),
    ).toBe(true);
    expect(soundMatches(sound('HitSound'), [])).toBe(true);
  });

  it('checks the normal bank on the normal sample only', () => {
    expect(soundMatches(sound('HitSoundDrum'), [normal('drum')])).toBe(true);
    expect(soundMatches(sound('HitSoundDrum'), [normal('soft')])).toBe(false);
    // a tick is not a normal sample: the bank asked for is not checked on it
    expect(
      soundMatches(sound('HitSoundDrum'), [{ name: 'slidertick', bank: 'soft', suffix: null }]),
    ).toBe(true);
  });

  it('needs one addition in the addition bank it names', () => {
    const trigger = sound('HitSoundSoftClap');
    expect(soundMatches(trigger, [normal('normal'), addition('clap', 'soft')])).toBe(true);
    expect(soundMatches(trigger, [normal('soft'), addition('clap', 'normal')])).toBe(false);
    // any addition in the bank satisfies the bank, the name is looked for on its own
    expect(
      soundMatches(trigger, [
        normal('normal'),
        addition('clap', 'normal'),
        addition('whistle', 'soft'),
      ]),
    ).toBe(true);
  });

  it('asks every sample for the suffix, ignoring case, and fails one that has none', () => {
    const trigger = sound('HitSound2');
    expect(soundMatches(trigger, [normal('normal', '2'), addition('clap', 'normal', '2')])).toBe(
      true,
    );
    expect(soundMatches(trigger, [normal('normal', '2'), addition('clap', 'normal')])).toBe(false);
    expect(soundMatches(trigger, [normal('normal')])).toBe(false);
    // 02 is not 2
    expect(soundMatches(sound('HitSound02'), [normal('normal', '2')])).toBe(false);
  });
});

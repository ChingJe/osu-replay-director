import { describe, expect, it } from 'vitest';
import { checkTimelineRules, DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import type { Damaged } from './edit-fixtures.ts';

describe('checkTimelineRules', () => {
  const problem = (change: (value: Damaged) => void) => {
    const value = structuredClone(DEFAULT_TIMELINE_RULES) as Damaged;
    change(value);
    return firstProblem(() => checkTimelineRules(value, 'rules'));
  };

  it('accepts the defaults', () => {
    expect(problem(() => {})).toBe(null);
    expect(problem((v) => (v.transition = { kind: 'fastForward', speed: 32 }))).toBe(null);
  });

  it('defaults to the classic failure effect', () => {
    expect(DEFAULT_TIMELINE_RULES.failure).toEqual({ style: 'classic', effectMs: 1500 });
  });

  it('defaults to a 0.8 s crossfade on the card side at the cards, and a cut between plays', () => {
    expect(DEFAULT_TIMELINE_RULES.cardTransition).toEqual({
      kind: 'crossfade',
      durationMs: 800,
      align: 'card',
      fadeGameplaySound: false,
    });
    expect(DEFAULT_TIMELINE_RULES.transition).toEqual({ kind: 'cut' });
  });

  it('takes a card transition that is a cut, fade or crossfade, centred or on the card side', () => {
    expect(problem((v) => (v.cardTransition = { kind: 'cut' }))).toBe(null);
    expect(problem((v) => (v.cardTransition.align = 'center'))).toBe(null);
    expect(problem((v) => (v.cardTransition.fadeGameplaySound = true))).toBe(null);
    expect(problem((v) => (v.cardTransition = { kind: 'fastForward', speed: 8 }))).toMatch(
      /cardTransition\.kind must be cut, fade or crossfade/,
    );
    expect(problem((v) => (v.cardTransition.durationMs = 5000))).toMatch(
      /cardTransition\.durationMs/,
    );
    expect(problem((v) => delete v.cardTransition)).toMatch(
      /rules\.cardTransition must be present/,
    );
  });

  it('keeps the transition between plays centred and without the gameplay sound', () => {
    expect(problem((v) => (v.transition = { ...v.cardTransition }))).toMatch(
      /transition\.align must be center/,
    );
    expect(
      problem(
        (v) => (v.transition = { ...v.cardTransition, align: 'center', fadeGameplaySound: true }),
      ),
    ).toMatch(/transition\.fadeGameplaySound must be false/);
  });

  it('refuses rules out of range or of the wrong shape', () => {
    expect(problem((v) => (v.intro.playerCard.duration = 999))).toMatch(
      /playerCard\.duration must be a number from 1000 to 60000/,
    );
    expect(problem((v) => (v.outro.results.duration = 60_001))).toMatch(/results\.duration/);
    expect(problem((v) => (v.intro.music = 'continue'))).toMatch(
      /intro\.music must be one of preview, none/,
    );
    expect(problem((v) => (v.outro.music = 'preview'))).toMatch(
      /outro\.music must be one of continue, none/,
    );
    expect(problem((v) => (v.failure.effectMs = 3001))).toMatch(/failure\.effectMs/);
    expect(problem((v) => (v.failure.style = 'shake'))).toMatch(/failure\.style/);
    // The failure card and "continue to the outro" are gone: a failed play always gets the results.
    expect(problem((v) => (v.failure.card = { enabled: true, duration: 4500 }))).toMatch(
      /failure must be an object with the fields style, effectMs/,
    );
    expect(problem((v) => (v.failure.continueToOutro = true))).toMatch(
      /failure must be an object with the fields style, effectMs/,
    );
    expect(problem((v) => delete v.failure.effectMs)).toMatch(/failure\.effectMs must be present/);
    expect(
      problem(
        (v) =>
          (v.transition = {
            kind: 'fade',
            durationMs: 50,
            align: 'center',
            fadeGameplaySound: false,
          }),
      ),
    ).toMatch(/transition\.durationMs/);
    expect(problem((v) => (v.hudContinuity = 'fade'))).toMatch(/hudContinuity/);
    expect(problem((v) => (v.extra = true))).toMatch(/^rules must be an object with the fields/);
  });

  it('accepts the mix at the ends of its ranges', () => {
    expect(
      problem((v) => {
        v.mix.gameplay.volumeDb = -60;
        v.mix.gameplay.stems.musicDb = 24;
        v.mix.cardMusic.volumeDb = 12;
        v.mix.master = { volumeDb: -60, normalize: false, targetLufs: -9 };
      }),
    ).toBe(null);
  });

  it('refuses a mix out of range or of the wrong shape', () => {
    expect(problem((v) => (v.mix.gameplay.volumeDb = 13))).toMatch(/mix\.gameplay\.volumeDb/);
    expect(problem((v) => (v.mix.gameplay.stems.effectsDb = 24.5))).toMatch(
      /mix\.gameplay\.stems\.effectsDb/,
    );
    expect(problem((v) => (v.mix.gameplay.stems.hitsoundsDb = -61))).toMatch(
      /mix\.gameplay\.stems\.hitsoundsDb/,
    );
    expect(problem((v) => (v.mix.cardMusic.volumeDb = Number.NaN))).toMatch(
      /mix\.cardMusic\.volumeDb/,
    );
    expect(problem((v) => (v.mix.master.volumeDb = 12.5))).toMatch(/mix\.master\.volumeDb/);
    expect(problem((v) => (v.mix.master.targetLufs = -25))).toMatch(/mix\.master\.targetLufs/);
    expect(problem((v) => (v.mix.master.normalize = 'yes'))).toMatch(/mix\.master\.normalize/);
    expect(problem((v) => delete v.mix)).toMatch(/rules\.mix must be present/);
    expect(problem((v) => (v.mix.gameplay.extra = 1))).toMatch(/mix\.gameplay must be an object/);
  });
});

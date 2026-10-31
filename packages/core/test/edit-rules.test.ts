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
    expect(problem((v) => (v.failure.card.enabled = 1))).toMatch(
      /failure\.card\.enabled must be true or false/,
    );
    expect(problem((v) => (v.transition = { kind: 'fade', durationMs: 50 }))).toMatch(
      /transition\.durationMs/,
    );
    expect(problem((v) => (v.hudContinuity = 'fade'))).toMatch(/hudContinuity/);
    expect(problem((v) => (v.extra = true))).toMatch(/^rules must be an object with the fields/);
  });
});

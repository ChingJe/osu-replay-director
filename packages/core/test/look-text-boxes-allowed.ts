/**
 * What the text box checks (`look-text-boxes.test.ts`) find in the built-in styles today and
 * let pass. Each entry is one pack and says where it applies: with which measurer (the
 * fixed-width font of the frame tests, or the pessimistic one) and in which tier of states (the
 * ordinary ones, or the extreme data set), so that a problem let pass with extreme data cannot hide
 * one with ordinary data, or one with the wide widths one with the plain widths. Every
 * measurer and tier an entry names must still find the problem, or the entry is stale and the test
 * fails: fixing a problem deletes its entry, and the list only ever gets shorter. Each has the
 * reason it is let pass. (A few are limits of the checker, and say so.)
 */
import type { TextRule } from '../../../test-support/frame-text-boxes.ts';
import type { MeasurerName, Tier } from './look-checks.ts';

export interface Allowed {
  /** A pack's id. */
  readonly pack: string;
  readonly rule: TextRule;
  /** The id of the text the rule is about, and of the other text for a pair (either order). */
  readonly a: string;
  readonly b?: string;
  readonly measurers: readonly MeasurerName[];
  readonly tiers: readonly Tier[];
  readonly reason: string;
}

/** The entries of one family of packs, one per look: `builtin:results` and `['arc', 'block']` are two packs. */
function allow(family: string, looks: readonly string[], entry: Omit<Allowed, 'pack'>): Allowed[] {
  return looks.map((look) => ({ ...entry, pack: `${family}.${look}` }));
}

export const ALLOWED: readonly Allowed[] = [
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'clipped',
    a: 'facts-ranked-1',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'The second word of the ranked-date label is cut by the clip of the facts group when the facts are measured wide.',
  }),
  ...allow('builtin:beatmapCard', ['arc'], {
    rule: 'outside-backing',
    a: 'bar-ar-figure',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'Checker limit: the figure is set on the fill of the bar, whose length is the value, not on a plate that the text has to fit in.',
  }),
  ...allow('builtin:beatmapCard', ['arcade'], {
    rule: 'same-row',
    a: 'bar-ar-figure',
    b: 'bar-ar-detail',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason: 'The AR figure and the detail beside it run into each other when measured wide.',
  }),
  ...allow('builtin:beatmapCard', ['hairline'], {
    rule: 'same-row',
    a: 'creator',
    b: 'ranked-text',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason: 'A long name of the mapper runs into the ranked date on the same line.',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'artist',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'artist',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'creator',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'creator',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'version',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:hitError', ['arc', 'arcade'], {
    rule: 'same-row',
    a: 'meh-value',
    b: 'miss-label',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:hitError', ['block'], {
    rule: 'same-row',
    a: 'meh-value',
    b: 'miss-label',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:hitError', ['arc', 'arcade', 'block'], {
    rule: 'same-row',
    a: 'miss-value',
    b: 'break-label',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:hitError', ['arcade'], {
    rule: 'same-row',
    a: 'ok-value',
    b: 'meh-label',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:hitError', ['arc', 'block'], {
    rule: 'same-row',
    a: 'ok-value',
    b: 'meh-label',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'count-1',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A seven-digit key count is wider than the block it sits in.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'count-2',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A seven-digit key count is wider than the block it sits in.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'speed-1',
    measurers: ['pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason: 'The BPM label is wider than its block when measured wide.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'speed-2',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'The BPM label is wider than its block when measured wide.',
  }),
  ...allow('builtin:keys', ['arc', 'block'], {
    rule: 'same-row',
    a: 'speed-1',
    b: 'count-1',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A seven-digit key count runs into the BPM figure beside it.',
  }),
  ...allow('builtin:keys', ['arc', 'block'], {
    rule: 'same-row',
    a: 'speed-2',
    b: 'count-2',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A seven-digit key count runs into the BPM figure beside it.',
  }),
  ...allow('builtin:keys', ['hairline'], {
    rule: 'squashed',
    a: 'count-1',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:keys', ['hairline'], {
    rule: 'squashed',
    a: 'count-2',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:leaderboard', ['arc', 'block'], {
    rule: 'same-row',
    a: 'name',
    b: 'pp',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A name of 15 wide letters runs into a five-digit pp on the same row.',
  }),
  ...allow('builtin:leaderboard', ['arc', 'arcade', 'block'], {
    rule: 'same-row',
    a: 'score',
    b: 'combo',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A ten-digit score runs into the combo beside it.',
  }),
  ...allow('builtin:leaderboard', ['hairline'], {
    rule: 'squashed',
    a: 'score',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerCard', ['block', 'hairline'], {
    rule: 'same-row',
    a: 'now-playing',
    b: 'np-title',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason: 'The now-playing caption runs into the title beside it when measured wide.',
  }),
  ...allow('builtin:playerCard', ['hairline'], {
    rule: 'same-row',
    a: 'now-playing',
    b: 'np-version',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'The now-playing caption runs into the title beside it when measured wide.',
  }),
  ...allow('builtin:playerCard', ['hairline'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'np-artist',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'np-title',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'np-version',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerInfo', ['arc'], {
    rule: 'outside-pack',
    a: 'global-number',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A seven-digit world rank leaves the box of the element on the right.',
  }),
  ...allow('builtin:playerInfo', ['block'], {
    rule: 'squashed',
    a: 'global-rank-number',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:pp', ['block'], {
    rule: 'outside-backing',
    a: 'rest',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A five-digit pp with its total is wider than the element and its plate.',
  }),
  ...allow('builtin:pp', ['block'], {
    rule: 'outside-backing',
    a: 'value',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A five-digit pp with its total is wider than the element and its plate.',
  }),
  ...allow('builtin:pp', ['arcade', 'block'], {
    rule: 'outside-pack',
    a: 'rest',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A five-digit pp with its total is wider than the element.',
  }),
  ...allow('builtin:pp', ['arcade', 'block'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A five-digit pp with its total is wider than the element.',
  }),
  ...allow('builtin:results', ['block'], {
    rule: 'outside-backing',
    a: 'counts-count',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A five-digit hit count is wider than its plate.',
  }),
  ...allow('builtin:results', ['hairline'], {
    rule: 'outside-backing',
    a: 'result-mods-text',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'The mod labels hang 6 px below the grade cover, with the fixed-width font too; to be checked in the picture whether that is meant.',
  }),
  ...allow('builtin:results', ['block'], {
    rule: 'outside-pack',
    a: 'pp-fc',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A five-digit full-combo pp leaves the card on the right.',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'hairline'], {
    rule: 'outside-pack',
    a: 'pp-fc',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A five-digit full-combo pp leaves the card on the right.',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block'], {
    rule: 'outside-pack',
    a: 'score',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A ten-digit score leaves the card on the right.',
  }),
  ...allow('builtin:results', ['hairline'], {
    rule: 'same-row',
    a: 'best-title',
    b: 'best-this',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason:
      'The title of the best scores and the label of this play run into each other in the heading row.',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'lit-when',
    b: 'lit-pp',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the date line runs under it.',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'row-when',
    b: 'row-pp',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the date line runs under it.',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'artist',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'artist',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'lit-title',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'version',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'stacked',
    a: 'lit-title',
    b: 'lit-pp',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the title runs under it.',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'stacked',
    a: 'row-title',
    b: 'row-pp',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the title runs under it.',
  }),
  ...allow('builtin:thumbnail', ['block'], {
    rule: 'outside-backing',
    a: 'diff-text',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A difficulty name of 80 wide letters is wider than the band it is set on.',
  }),
  ...allow('builtin:thumbnail', ['hairline'], {
    rule: 'outside-backing',
    a: 'mod-text',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A long mod list is wider than the band it is set on.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'block'], {
    rule: 'outside-backing',
    a: 'name',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason: 'A long player name is wider than its plate when measured wide.',
  }),
  ...allow('builtin:thumbnail', ['arcade', 'block', 'hairline'], {
    rule: 'outside-pack',
    a: 'diff-text',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason:
      'A difficulty name of 80 wide letters is not cut or shrunk and leaves the thumbnail on both sides.',
  }),
  ...allow('builtin:thumbnail', ['arc'], {
    rule: 'outside-pack',
    a: 'diff-text',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason:
      'A difficulty name of 80 wide letters is not cut or shrunk and leaves the thumbnail on both sides.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'outside-pack',
    a: 'mod-text',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A long mod list leaves the thumbnail on the right.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'combo-text',
    b: 'diff-text',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A difficulty name of 80 wide letters runs into the combo and the BPM beside it.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'diff-text',
    b: 'bpm-text',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'A difficulty name of 80 wide letters runs into the combo and the BPM beside it.',
  }),
  ...allow('builtin:thumbnail', ['hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-accent',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'The grade runs into the caption beside it when the caption is a long mod list.',
  }),
  ...allow('builtin:thumbnail', ['hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-plain',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason: 'The grade runs into the caption beside it when the caption is a long mod list.',
  }),
  ...allow('builtin:thumbnail', ['hairline'], {
    rule: 'same-row',
    a: 'result-text',
    b: 'stars-word',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A four-digit miss count runs into the stars label beside it.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'stars-value',
    b: 'pp-text',
    measurers: ['pessimistic'],
    tiers: ['extreme'],
    reason: 'A two-digit star rating runs into the pp beside it when the pp has five digits.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:thumbnail', ['arc', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:thumbnail', ['arcade', 'block'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['fixed-width', 'pessimistic'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:thumbnail', ['arc', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['pessimistic'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
];

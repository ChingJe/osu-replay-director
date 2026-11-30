/**
 * What the text box checks (`look-text-boxes.test.ts`) find in the built-in styles today and
 * let pass, one entry each with the reason it is let pass. Each is a problem to fix, not a
 * design: fixing one deletes its entry, and an entry that matches nothing fails the test, so the
 * list only ever gets shorter. (A few entries are limits of the checker, and say so.)
 */
import type { TextRule } from '../../../test-support/frame-text-boxes.ts';

export interface Allowed {
  /** A pack's id, or the start of ids ending in `*` (`builtin:results.*`). */
  readonly pack: string;
  readonly rule: TextRule;
  /** The id of the text the rule is about, and of the other text for a pair (either order). */
  readonly a: string;
  readonly b?: string;
  readonly reason: string;
}

export const ALLOWED: readonly Allowed[] = [
  {
    pack: 'builtin:beatmapCard.*',
    rule: 'clipped',
    a: 'facts-ranked-1',
    reason:
      'The second word of the ranked-date label is cut by the clip of the facts group when the facts are measured wide.',
  },
  {
    pack: 'builtin:beatmapCard.arc',
    rule: 'outside-backing',
    a: 'bar-ar-figure',
    reason:
      'Checker limit: the figure is set on the fill of the bar, whose length is the value, not on a plate that the text has to fit in.',
  },
  {
    pack: 'builtin:beatmapCard.arcade',
    rule: 'same-row',
    a: 'bar-ar-figure',
    b: 'bar-ar-detail',
    reason: 'The AR figure and the detail beside it run into each other when measured wide.',
  },
  {
    pack: 'builtin:beatmapCard.hairline',
    rule: 'same-row',
    a: 'creator',
    b: 'ranked-text',
    reason: 'A long name of the mapper runs into the ranked date on the same line.',
  },
  {
    pack: 'builtin:beatmapCard.*',
    rule: 'squashed',
    a: 'artist',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:beatmapCard.*',
    rule: 'squashed',
    a: 'creator',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:beatmapCard.*',
    rule: 'squashed',
    a: 'title',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:beatmapCard.*',
    rule: 'squashed',
    a: 'version',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:hitError.*',
    rule: 'same-row',
    a: 'meh-value',
    b: 'miss-label',
    reason: 'A four-digit count runs into the label of the next count in the row.',
  },
  {
    pack: 'builtin:hitError.*',
    rule: 'same-row',
    a: 'miss-value',
    b: 'break-label',
    reason: 'A four-digit count runs into the label of the next count in the row.',
  },
  {
    pack: 'builtin:hitError.*',
    rule: 'same-row',
    a: 'ok-value',
    b: 'meh-label',
    reason: 'A four-digit count runs into the label of the next count in the row.',
  },
  {
    pack: 'builtin:keys.block',
    rule: 'outside-backing',
    a: 'count-1',
    reason: 'A seven-digit key count is wider than the block it sits in.',
  },
  {
    pack: 'builtin:keys.block',
    rule: 'outside-backing',
    a: 'count-2',
    reason: 'A seven-digit key count is wider than the block it sits in.',
  },
  {
    pack: 'builtin:keys.block',
    rule: 'outside-backing',
    a: 'speed-1',
    reason: 'The BPM label is wider than its block when measured wide.',
  },
  {
    pack: 'builtin:keys.block',
    rule: 'outside-backing',
    a: 'speed-2',
    reason: 'The BPM label is wider than its block when measured wide.',
  },
  {
    pack: 'builtin:keys.arc',
    rule: 'same-row',
    a: 'speed-1',
    b: 'count-1',
    reason: 'A seven-digit key count runs into the BPM figure beside it.',
  },
  {
    pack: 'builtin:keys.block',
    rule: 'same-row',
    a: 'speed-1',
    b: 'count-1',
    reason: 'A seven-digit key count runs into the BPM figure beside it.',
  },
  {
    pack: 'builtin:keys.arc',
    rule: 'same-row',
    a: 'speed-2',
    b: 'count-2',
    reason: 'A seven-digit key count runs into the BPM figure beside it.',
  },
  {
    pack: 'builtin:keys.block',
    rule: 'same-row',
    a: 'speed-2',
    b: 'count-2',
    reason: 'A seven-digit key count runs into the BPM figure beside it.',
  },
  {
    pack: 'builtin:keys.hairline',
    rule: 'squashed',
    a: 'count-1',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:keys.hairline',
    rule: 'squashed',
    a: 'count-2',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:leaderboard.arc',
    rule: 'same-row',
    a: 'name',
    b: 'pp',
    reason: 'A name of 15 wide letters runs into a five-digit pp on the same row.',
  },
  {
    pack: 'builtin:leaderboard.block',
    rule: 'same-row',
    a: 'name',
    b: 'pp',
    reason: 'A name of 15 wide letters runs into a five-digit pp on the same row.',
  },
  {
    pack: 'builtin:leaderboard.*',
    rule: 'same-row',
    a: 'score',
    b: 'combo',
    reason: 'A ten-digit score runs into the combo beside it.',
  },
  {
    pack: 'builtin:leaderboard.hairline',
    rule: 'squashed',
    a: 'score',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:playerCard.block',
    rule: 'same-row',
    a: 'now-playing',
    b: 'np-title',
    reason: 'The now-playing caption runs into the title beside it when measured wide.',
  },
  {
    pack: 'builtin:playerCard.hairline',
    rule: 'same-row',
    a: 'now-playing',
    b: 'np-title',
    reason: 'The now-playing caption runs into the title beside it when measured wide.',
  },
  {
    pack: 'builtin:playerCard.hairline',
    rule: 'same-row',
    a: 'now-playing',
    b: 'np-version',
    reason: 'The now-playing caption runs into the title beside it when measured wide.',
  },
  {
    pack: 'builtin:playerCard.*',
    rule: 'squashed',
    a: 'name',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:playerCard.*',
    rule: 'squashed',
    a: 'np-artist',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:playerCard.*',
    rule: 'squashed',
    a: 'np-title',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:playerCard.*',
    rule: 'squashed',
    a: 'np-version',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:playerInfo.arc',
    rule: 'outside-pack',
    a: 'global-number',
    reason: 'A seven-digit world rank leaves the box of the element on the right.',
  },
  {
    pack: 'builtin:playerInfo.block',
    rule: 'squashed',
    a: 'global-rank-number',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:pp.block',
    rule: 'outside-backing',
    a: 'rest',
    reason: 'A five-digit pp with its total is wider than the element and its plate.',
  },
  {
    pack: 'builtin:pp.block',
    rule: 'outside-backing',
    a: 'value',
    reason: 'A five-digit pp with its total is wider than the element and its plate.',
  },
  {
    pack: 'builtin:pp.arcade',
    rule: 'outside-pack',
    a: 'rest',
    reason: 'A five-digit pp with its total is wider than the element.',
  },
  {
    pack: 'builtin:pp.block',
    rule: 'outside-pack',
    a: 'rest',
    reason: 'A five-digit pp with its total is wider than the element.',
  },
  {
    pack: 'builtin:pp.arcade',
    rule: 'outside-pack',
    a: 'value',
    reason: 'A five-digit pp with its total is wider than the element.',
  },
  {
    pack: 'builtin:pp.block',
    rule: 'outside-pack',
    a: 'value',
    reason: 'A five-digit pp with its total is wider than the element.',
  },
  {
    pack: 'builtin:results.block',
    rule: 'outside-backing',
    a: 'counts-count',
    reason: 'A five-digit hit count is wider than its plate.',
  },
  {
    pack: 'builtin:results.hairline',
    rule: 'outside-backing',
    a: 'result-mods-text',
    reason:
      'The mod labels hang 6 px below the grade cover, with the fixed-width font too; to be checked in the picture whether that is meant.',
  },
  {
    pack: 'builtin:results.*',
    rule: 'outside-pack',
    a: 'pp-fc',
    reason: 'A five-digit full-combo pp leaves the card on the right.',
  },
  {
    pack: 'builtin:results.*',
    rule: 'outside-pack',
    a: 'score',
    reason: 'A ten-digit score leaves the card on the right.',
  },
  {
    pack: 'builtin:results.hairline',
    rule: 'same-row',
    a: 'best-title',
    b: 'best-this',
    reason:
      'The title of the best scores and the label of this play run into each other in the heading row.',
  },
  {
    pack: 'builtin:results.*',
    rule: 'same-row',
    a: 'lit-when',
    b: 'lit-pp',
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the date line runs under it.',
  },
  {
    pack: 'builtin:results.*',
    rule: 'same-row',
    a: 'row-when',
    b: 'row-pp',
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the date line runs under it.',
  },
  {
    pack: 'builtin:results.*',
    rule: 'squashed',
    a: 'artist',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:results.*',
    rule: 'squashed',
    a: 'lit-title',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:results.*',
    rule: 'squashed',
    a: 'title',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:results.*',
    rule: 'squashed',
    a: 'version',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:results.*',
    rule: 'stacked',
    a: 'lit-title',
    b: 'lit-pp',
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the title runs under it.',
  },
  {
    pack: 'builtin:results.*',
    rule: 'stacked',
    a: 'row-title',
    b: 'row-pp',
    reason:
      'A five-digit pp takes more room than the row keeps for it (four digits were fixed): the title runs under it.',
  },
  {
    pack: 'builtin:thumbnail.arc',
    rule: 'outside-backing',
    a: 'name',
    reason: 'A long player name is wider than its plate when measured wide.',
  },
  {
    pack: 'builtin:thumbnail.block',
    rule: 'outside-backing',
    a: 'name',
    reason: 'A long player name is wider than its plate when measured wide.',
  },
  {
    pack: 'builtin:thumbnail.*',
    rule: 'outside-pack',
    a: 'diff-text',
    reason:
      'A difficulty name of 80 wide letters is not cut or shrunk and leaves the thumbnail on both sides.',
  },
  {
    pack: 'builtin:thumbnail.*',
    rule: 'outside-pack',
    a: 'mod-text',
    reason: 'A long mod list leaves the thumbnail on the right.',
  },
  {
    pack: 'builtin:thumbnail.*',
    rule: 'same-row',
    a: 'combo-text',
    b: 'diff-text',
    reason: 'A difficulty name of 80 wide letters runs into the combo and the BPM beside it.',
  },
  {
    pack: 'builtin:thumbnail.*',
    rule: 'same-row',
    a: 'diff-text',
    b: 'bpm-text',
    reason: 'A difficulty name of 80 wide letters runs into the combo and the BPM beside it.',
  },
  {
    pack: 'builtin:thumbnail.hairline',
    rule: 'same-row',
    a: 'grade',
    b: 'caption-accent',
    reason: 'The grade runs into the caption beside it when the caption is a long mod list.',
  },
  {
    pack: 'builtin:thumbnail.hairline',
    rule: 'same-row',
    a: 'grade',
    b: 'caption-plain',
    reason: 'The grade runs into the caption beside it when the caption is a long mod list.',
  },
  {
    pack: 'builtin:thumbnail.hairline',
    rule: 'same-row',
    a: 'result-text',
    b: 'stars-word',
    reason: 'A four-digit miss count runs into the stars label beside it.',
  },
  {
    pack: 'builtin:thumbnail.*',
    rule: 'same-row',
    a: 'stars-value',
    b: 'pp-text',
    reason: 'A two-digit star rating runs into the pp beside it when the pp has five digits.',
  },
  {
    pack: 'builtin:thumbnail.*',
    rule: 'squashed',
    a: 'name',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
  {
    pack: 'builtin:thumbnail.*',
    rule: 'squashed',
    a: 'title',
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  },
];

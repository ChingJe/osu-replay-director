/**
 * What the text box checks of the real fonts (`look-checks.e2e.ts`) find in the built-in styles
 * today and let pass; the rules of the list are those of the unit tests' one
 * (`packages/core/test/look-text-boxes-allowed.ts`), with the measurer always `real-font`. A
 * problem that depends on the system's fonts (the CJK ones: WenQuanYi under WSL, the system fonts
 * on Windows) names the platforms it is found on.
 */
import { allow } from '../test-support/look-allowlist.ts';
import type { Allowed } from '../test-support/look-allowlist.ts';

export const REAL_FONT_ALLOWED: readonly Allowed[] = [
  ...allow('builtin:accuracy', ['hairline'], {
    rule: 'outside-pack',
    a: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.",
  }),
  ...allow('builtin:accuracy', ['hairline'], {
    rule: 'outside-pack',
    a: 'percent',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.",
  }),
  ...allow('builtin:accuracy', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.",
  }),
  ...allow('builtin:beatmapCard', ['arc'], {
    rule: 'outside-backing',
    a: 'bar-ar-figure',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'Checker limit: the figure is set on the fill of the bar, whose length is the value, not on a plate that the text has to fit in.',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'artist',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'hairline'], {
    rule: 'squashed',
    a: 'creator',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['block'], {
    rule: 'squashed',
    a: 'creator',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:beatmapCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'version',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:bpm', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.",
  }),
  ...allow('builtin:hitError', ['arc', 'arcade', 'block'], {
    rule: 'same-row',
    a: 'meh-value',
    b: 'miss-label',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:hitError', ['arc', 'arcade', 'block'], {
    rule: 'same-row',
    a: 'miss-value',
    b: 'break-label',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:hitError', ['arc', 'arcade'], {
    rule: 'same-row',
    a: 'ok-value',
    b: 'meh-label',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A four-digit count runs into the label of the next count in the row.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'count-1',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A seven-digit key count is wider than the block it is counted in.',
  }),
  ...allow('builtin:keys', ['block'], {
    rule: 'outside-backing',
    a: 'count-2',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A seven-digit key count is wider than the block it is counted in.',
  }),
  ...allow('builtin:keys', ['arc'], {
    rule: 'same-row',
    a: 'speed-1',
    b: 'count-1',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A three-digit speed and a seven-digit key count run into each other on the row.',
  }),
  ...allow('builtin:keys', ['arc'], {
    rule: 'same-row',
    a: 'speed-2',
    b: 'count-2',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A three-digit speed and a seven-digit key count run into each other on the row.',
  }),
  ...allow('builtin:keys', ['hairline'], {
    rule: 'squashed',
    a: 'count-1',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A figure of seven to ten characters is shrunk to fit the space the pack leaves for it, past the least squeeze that stays readable.',
  }),
  ...allow('builtin:keys', ['hairline'], {
    rule: 'squashed',
    a: 'count-2',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A figure of seven to ten characters is shrunk to fit the space the pack leaves for it, past the least squeeze that stays readable.',
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'outside-backing',
    a: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'The grade letter is about 2.6 px wider, in the real font, than the corner badge of the stand-in avatar it is set on.',
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'outside-backing',
    a: 'grade-follow',
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason:
      'The grade letter is about 2.6 px wider, in the real font, than the corner badge of the stand-in avatar it is set on.',
  }),
  ...allow('builtin:leaderboard', ['arc', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'name',
    b: 'pp',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A long name (fifteen wide letters) runs into the pp figure on its row.',
  }),
  ...allow('builtin:leaderboard', ['arc', 'arcade'], {
    rule: 'same-row',
    a: 'score',
    b: 'combo',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A score of ten characters runs into the combo beside it on the row.',
  }),
  ...allow('builtin:leaderboard', ['arcade'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:leaderboard', ['hairline'], {
    rule: 'squashed',
    a: 'score',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A figure of seven to ten characters is shrunk to fit the space the pack leaves for it, past the least squeeze that stays readable.',
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'stacked',
    a: 'initial',
    b: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "The stand-in avatar's initial and the grade letter at its corner overlap by under 3 px in the real font.",
  }),
  ...allow('builtin:leaderboard', ['arc'], {
    rule: 'stacked',
    a: 'name',
    b: 'mods-text',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A long name runs into the mods under it on the next line.',
  }),
  ...allow('builtin:playerCard', ['hairline'], {
    rule: 'same-row',
    a: 'now-playing',
    b: 'np-title',
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason:
      'The caption "now playing", set in capitals with wide letter spacing, is wider in the real font than the room left for it before the title starts.',
  }),
  ...allow('builtin:playerCard', ['hairline'], {
    rule: 'same-row',
    a: 'now-playing',
    b: 'np-version',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'With no title the difficulty name starts where the title would, under the caption.',
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'np-artist',
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:playerCard', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'np-version',
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['hairline'], {
    rule: 'outside-backing',
    a: 'result-mods-text',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "The mods are set beside the grade picture and the cover rectangle that is drawn under the grade is narrower than they are; the checker takes it for the mods' backing.",
  }),
  ...allow('builtin:results', ['arc', 'arcade'], {
    rule: 'outside-pack',
    a: 'pp-fc',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'The full-combo pp line of a five-digit pp figure reaches past the right edge of the frame.',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'artist',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'lit-title',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:results', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'version',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:score', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.",
  }),
  ...allow('builtin:stars', ['hairline'], {
    rule: 'outside-pack',
    a: 'value',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Real fonts only: the real font's ascent and descent make the text's box a little taller than the 36 px the pack is laid out in, so the box ends under a pixel past the pack's edge; the drawn glyphs are inside.",
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'outside-pack',
    a: 'diff-text',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A difficulty name of eighty wide letters is not shortened and is far wider than the picture.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'hairline'], {
    rule: 'outside-pack',
    a: 'mod-text',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'The list of every mod, set on one line, is wider than the picture.',
  }),
  ...allow('builtin:thumbnail', ['arcade'], {
    rule: 'outside-pack',
    a: 'result-text',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "The result's text box is taller than its glyphs and reaches under 2 px past the top of the picture; the drawn glyphs do not.",
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade'], {
    rule: 'same-row',
    a: 'combo-text',
    b: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      "Checker limit: the box of the big grade letter (the font's ascent and descent at a very large size) reaches up past the rule that carries the combo; the drawn letter does not touch it.",
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'combo-text',
    b: 'diff-text',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'The difficulty name of eighty wide letters, not shortened, runs across the rule over the combo.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'same-row',
    a: 'diff-text',
    b: 'bpm-text',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'The difficulty name of eighty wide letters, not shortened, runs across the rule over the bpm.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade'], {
    rule: 'same-row',
    a: 'diff-text',
    b: 'grade',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'The difficulty name of eighty wide letters, not shortened, runs across the rule and the big grade letter.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-plain',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'The caption with the list of every mod is wider than the room beside the big grade letter, whose box it shares a row with.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'hairline'], {
    rule: 'same-row',
    a: 'grade',
    b: 'caption-accent',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'The caption with the list of every mod is wider than the room beside the big grade letter, whose box it shares a row with.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade'], {
    rule: 'same-row',
    a: 'stars-value',
    b: 'pp-text',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason: 'A two-digit star rating runs into the pp beside it when the pp has five digits.',
  }),
  ...allow('builtin:thumbnail', ['arc', 'arcade', 'block', 'hairline'], {
    rule: 'squashed',
    a: 'name',
    measurers: ['real-font'],
    tiers: ['ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:thumbnail', ['arc', 'hairline'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['real-font'],
    tiers: ['extreme'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
  ...allow('builtin:thumbnail', ['arcade', 'block'], {
    rule: 'squashed',
    a: 'title',
    measurers: ['real-font'],
    tiers: ['extreme', 'ordinary'],
    reason:
      'A long text is shrunk to fit its box, not shortened, and goes under the least squeeze that stays readable; it wants a different fit (an ellipsis, or wrapping).',
  }),
];

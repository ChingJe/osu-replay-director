/**
 * The text box problems of the thumbnails of the sets the font matrix (`thumbnail-font-matrix.test.ts`)
 * finds, as `set | tier | rule | text | other text`, measured with the real widths of the shipped
 * fonts. They are listed, not fixed: a person can put any of the shipped fonts on any role, and the
 * layouts of the sets are drawn for their own fonts. Fixing one deletes its line, and a line that
 * is not found any more fails the check.
 *
 * Riso prints the grade twice, the second ink a few pixels below and right of the letter, so the
 * `grade-ink` rows are the copy of the letter that overlaps the letter and what the letter touches.
 *
 * `KNOWN`: in at least one combination of fonts (any role in any font). `OWN_KNOWN`: with the
 * fonts of the set's own theme, which the measurers with no fonts of the other look checks also see
 * (a long title is shrunk to fit).
 *
 * A single big letter or a count (the grade, the combo, the result tag) is held by where its glyphs
 * are, from the baseline to the capital height, not by its font box (`frame-text-boxes.ts`), so
 * the rows that were only the empty room of that box under a grade or above a count are not here.
 * Newsreader is not held by its glyphs (its serifs and round letters reach up to 4 % of the box past
 * the capital height), so the grade rows in it (`numbers=newsreader`) stay on `KNOWN` as box contact
 * the check cannot split from ink; the real renderer's lists say whether the ink touches. The other
 * row left is a grade and an accuracy whose boxes overlap in width by a few pixels; the side
 * bearings of the letters are not known to the measurer, so it cannot say they do not touch.
 *
 * The widths ignore kerning and positioning rules and take side bearings as 0, so a borderline case
 * can be missed or invented; the check of the renderer's own fonts is the reference.
 */
export const KNOWN: readonly string[] = [
  'arc | extreme | same-row | combo-text | grade',
  'arc | extreme | same-row | grade | caption-accent',
  'arc | extreme | same-row | grade | caption-plain',
  'arc | extreme | squashed | title | ',
  'arc | extreme | stacked | grade | caption-accent',
  'arc | ordinary | same-row | combo-text | grade',
  'arc | ordinary | squashed | title | ',
  'arcade | extreme | same-row | combo-text | grade',
  'arcade | extreme | same-row | grade | acc',
  'arcade | extreme | same-row | grade | caption-accent',
  'arcade | extreme | same-row | grade | caption-plain',
  'arcade | extreme | squashed | title | ',
  'arcade | extreme | stacked | grade | caption-accent',
  'arcade | extreme | stacked | grade | caption-plain',
  'arcade | ordinary | same-row | combo-text | grade',
  'arcade | ordinary | squashed | title | ',
  'block | extreme | squashed | title | ',
  'block | ordinary | squashed | title | ',
  'facet | extreme | squashed | title | ',
  'facet | ordinary | squashed | title | ',
  'hairline | extreme | same-row | combo-text | grade',
  'hairline | extreme | same-row | grade | caption-accent',
  'hairline | extreme | same-row | grade | caption-plain',
  'hairline | extreme | squashed | title | ',
  'hairline | extreme | stacked | grade | caption-accent',
  'hairline | extreme | stacked | grade | caption-plain',
  'hairline | ordinary | same-row | combo-text | grade',
  'hairline | ordinary | squashed | title | ',
  'riso | extreme | same-row | combo-text | grade',
  'riso | extreme | same-row | combo-text | grade-ink',
  'riso | extreme | same-row | grade | acc',
  'riso | extreme | same-row | grade | caption-accent',
  'riso | extreme | same-row | grade | caption-plain',
  'riso | extreme | same-row | grade-ink | acc',
  'riso | extreme | same-row | grade-ink | caption-accent',
  'riso | extreme | same-row | grade-ink | caption-plain',
  'riso | extreme | same-row | grade-ink | grade',
  'riso | extreme | squashed | title | ',
  'riso | extreme | stacked | grade | caption-accent',
  'riso | extreme | stacked | grade-ink | caption-accent',
  'riso | extreme | stacked | grade-ink | caption-plain',
  'riso | ordinary | same-row | combo-text | grade',
  'riso | ordinary | same-row | combo-text | grade-ink',
  'riso | ordinary | same-row | grade-ink | grade',
  'riso | ordinary | squashed | title | ',
  'visor | extreme | same-row | combo-text | grade',
  'visor | extreme | same-row | grade | caption-accent',
  'visor | extreme | same-row | grade | caption-plain',
  'visor | extreme | squashed | grade | ',
  'visor | extreme | squashed | title | ',
  'visor | extreme | stacked | grade | caption-accent',
  'visor | extreme | stacked | grade | caption-plain',
  'visor | ordinary | same-row | combo-text | grade',
  'visor | ordinary | squashed | title | ',
];

/** See `KNOWN`. */
export const OWN_KNOWN: readonly string[] = [
  'arc | extreme | squashed | title | ',
  'arcade | extreme | squashed | title | ',
  'block | extreme | squashed | title | ',
  'block | ordinary | squashed | title | ',
  'facet | extreme | squashed | title | ',
  'facet | ordinary | squashed | title | ',
  'hairline | extreme | squashed | title | ',
  'riso | extreme | same-row | grade-ink | grade',
  'riso | extreme | squashed | title | ',
  'riso | ordinary | same-row | grade-ink | grade',
  'visor | extreme | squashed | title | ',
  'visor | extreme | stacked | grade | caption-accent',
  'visor | extreme | stacked | grade | caption-plain',
  'visor | ordinary | squashed | title | ',
];

/**
 * The text box problems of the four thumbnails the font matrix (`thumbnail-font-matrix.test.ts`)
 * finds, as `set | tier | rule | text | other text`, measured with the real widths of the shipped
 * fonts. They are listed, not fixed: a person can put any of the five fonts on any role, and the
 * layouts of the sets are drawn for their own fonts. Fixing one deletes its line, and a line that
 * is not found any more fails the check.
 *
 * `KNOWN`: in at least one combination of fonts (any role in any font). `OWN_KNOWN`: with the
 * fonts of the set's own theme, which the measurers with no fonts of the other look checks also see
 * (a long title is shrunk to fit).
 *
 * The widths ignore kerning and positioning rules and take side bearings as 0, so a borderline case
 * can be missed or invented; the check of the renderer's own fonts is the reference.
 */
export const KNOWN: readonly string[] = [
  'arc | extreme | same-row | combo-text | grade',
  'arc | extreme | same-row | grade | caption-accent',
  'arc | extreme | same-row | grade | caption-plain',
  'arc | extreme | squashed | title | ',
  'arc | ordinary | same-row | combo-text | grade',
  'arcade | extreme | outside-pack | result-text | ',
  'arcade | extreme | same-row | combo-text | grade',
  'arcade | extreme | same-row | grade | acc',
  'arcade | extreme | same-row | grade | caption-accent',
  'arcade | extreme | same-row | grade | caption-plain',
  'arcade | extreme | same-row | stars-value | pp-text',
  'arcade | extreme | squashed | title | ',
  'arcade | ordinary | outside-pack | result-text | ',
  'arcade | ordinary | same-row | combo-text | grade',
  'block | extreme | squashed | title | ',
  'block | ordinary | squashed | title | ',
  'hairline | extreme | same-row | combo-text | grade',
  'hairline | extreme | same-row | grade | caption-accent',
  'hairline | extreme | same-row | grade | caption-plain',
  'hairline | extreme | squashed | title | ',
  'hairline | ordinary | same-row | combo-text | grade',
];

/** See `KNOWN`. */
export const OWN_KNOWN: readonly string[] = [
  'arc | extreme | same-row | combo-text | grade',
  'arc | extreme | same-row | grade | caption-accent',
  'arc | extreme | same-row | grade | caption-plain',
  'arc | extreme | squashed | title | ',
  'arc | ordinary | same-row | combo-text | grade',
  'arcade | extreme | outside-pack | result-text | ',
  'arcade | extreme | same-row | combo-text | grade',
  'arcade | extreme | same-row | grade | caption-accent',
  'arcade | extreme | same-row | grade | caption-plain',
  'arcade | extreme | squashed | title | ',
  'arcade | ordinary | outside-pack | result-text | ',
  'arcade | ordinary | same-row | combo-text | grade',
  'block | extreme | squashed | title | ',
  'block | ordinary | squashed | title | ',
  'hairline | extreme | same-row | grade | caption-plain',
  'hairline | extreme | squashed | title | ',
];

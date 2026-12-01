/**
 * The keyword properties whose value may be an enum parameter instead of a keyword, and how that
 * is written. The validator (which checks the parameter's choices) and the runtime (which reads
 * the parameter's value) share these, so that they cannot disagree on what is allowed.
 */

/** The keyword properties (and the `anchor` of `follow`) that may read an enum parameter. */
export const PARAMETRIC_KEYWORDS: readonly string[] = [
  'blend',
  'fit',
  'align',
  'valign',
  'cap',
  'join',
  'shrink',
  'overflow',
  'textEdge',
  'strokeAlign',
  'anchor',
];

/** A keyword property that reads one parameter: `var(--key)`; the key is the first group. */
export const PARAMETER_REFERENCE = /^var\(--([a-z][a-zA-Z0-9]{0,31})\)$/;

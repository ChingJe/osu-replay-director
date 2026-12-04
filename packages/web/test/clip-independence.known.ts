// The settings that are still shared between clips, or kept by the project or the settings but
// drawn into every clip, as `clip-independence.test.ts` finds them. The test fails for a violation
// that is not listed here and for a listed one that no longer happens, so this list only gets
// shorter: the change that makes a setting belong to its clip deletes its lines.
//
// `property` is a catalogue id (`clipProperties`) or the id of a project edit (`PROJECT_EDITS`);
// `owner` is the kind of clip the property is set on, or `project` for an edit that is not made on a
// clip.

export interface KnownViolation {
  readonly property: string;
  readonly owner: string;
  /**
   * The kinds of clips (`element:pp`…, and `thumbnail`) whose stored value or draw input change when
   * the property is set: a new kind that changes is a new violation hidden behind a known one.
   */
  readonly changes: readonly string[];
  /** What is shared, in English. */
  readonly reason: string;
}

const AUTO =
  'The mods and the cursor Auto plays with are kept in the settings, so a change reaches every project that plays Auto.';

const on = (
  owner: string,
  reason: string,
  changes: readonly string[],
  properties: readonly string[],
): KnownViolation[] => properties.map((property) => ({ property, owner, reason, changes }));

const PLAYFIELD_ONLY = ['playfield'];

export const KNOWN_VIOLATIONS: readonly KnownViolation[] = [
  ...on('project', AUTO, PLAYFIELD_ONLY, ['play:autoMods', 'play:autoCursor']),
];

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
  /** What is shared, in English. */
  readonly reason: string;
}

const LEADERBOARD =
  'The play’s place is worked out from the first leaderboard clip that is on, and every clip and the thumbnail that show it take the order, the size and the mods filter from there.';
const STEMS =
  'The levels of the game sound are kept on the track, so one edit changes every game sound clip on it.';
const PLAYFIELD =
  'The skin and the gameplay look are kept by the project and drawn into every playfield.';
const HITSOUNDS =
  'Whether the skin’s hit sounds replace the beatmap’s is kept by the project and applies to every game sound clip.';
const THEME =
  'The accent of the component theme is kept by the project (or by the settings for the classic theme) and drawn into every clip and the thumbnail.';
const AUTO =
  'The mods and the cursor Auto plays with are kept in the settings, so a change reaches every project that plays Auto.';

const on = (owner: string, reason: string, properties: readonly string[]): KnownViolation[] =>
  properties.map((property) => ({ property, owner, reason }));

export const KNOWN_VIOLATIONS: readonly KnownViolation[] = [
  ...on('element:leaderboard', LEADERBOARD, [
    'option:order',
    'option:boardSize',
    'option:modsMode',
    'option:modsCombos',
    'option:modsHd',
    'option:modsSd',
    'option:modsPf',
  ]),
  ...on('gameplayAudio', STEMS, ['stem:musicDb', 'stem:hitsoundsDb', 'stem:effectsDb']),
  ...on('project', STEMS, ['mixer:stems']),
  ...on('project', PLAYFIELD, [
    'project:skin',
    'topbar:skin',
    'project:cursorSize',
    'project:automaticCursorSize',
    'project:hideHit300',
    'project:ignoreBeatmapSkin',
    'project:ignoreBeatmapColours',
  ]),
  ...on('project', HITSOUNDS, ['project:ignoreBeatmapHitsounds']),
  ...on('project', THEME, ['thumbnail:accent', 'settings:exportAccent']),
  ...on('project', AUTO, ['play:autoMods', 'play:autoCursor']),
];

/**
 * The elements every built-in skin provides. The built-in skin is the
 * fallback for anything a user's skin lacks, so it covers every osu!standard
 * gameplay element the player draws or plays.
 *
 * Optional elements whose mere presence changes how the game draws something
 * else are deliberately left out, because a fallback copy would wrongly
 * switch that behaviour on for user skins that do not have them:
 * `sliderstartcircle` (and its overlay) replaces the hit circle on slider
 * heads, `spinner-background` / `spinner-circle` select the old
 * spinner layout, `cursormiddle` adds a second cursor layer, and
 * `scorebar-ki*` / `scorebar-marker` change the health bar layout.
 *
 * `sliderendcircle` and its overlay are the exception: they are blank, so
 * that slider tails and repeats show no circle. The player only takes them
 * from the skin `hitcircle` comes from, so a user skin with its own hit
 * circle is not affected by the fallback copies.
 */

/** Images that are fully transparent on purpose. */
export const BLANK_IMAGES: readonly string[] = ['sliderendcircle', 'sliderendcircleoverlay'];

/** Images, by element name (the files are `<name>@2x.png` or `<name>.png`). */
export const SKIN_IMAGES: readonly string[] = [
  // Hit circles
  'hitcircle',
  'hitcircleoverlay',
  'approachcircle',
  'lighting',
  ...Array.from({ length: 10 }, (_, d) => `default-${d}`),
  // Sliders
  'sliderb0',
  'sliderfollowcircle',
  'reversearrow',
  'sliderendcircle',
  'sliderendcircleoverlay',
  'sliderscorepoint',
  'followpoint',
  // Spinner (the newer layout)
  'spinner-glow',
  'spinner-bottom',
  'spinner-top',
  'spinner-middle',
  'spinner-middle2',
  'spinner-approachcircle',
  'spinner-spin',
  'spinner-clear',
  'spinner-rpm',
  // Judgements
  'hit0',
  'hit50',
  'hit100',
  'hit100k',
  'hit300',
  'hit300g',
  'hit300k',
  'sliderendmiss',
  'slidertickmiss',
  // Cursor
  'cursor',
  'cursortrail',
  // Score, combo and accuracy font
  ...Array.from({ length: 10 }, (_, d) => `score-${d}`),
  'score-comma',
  'score-dot',
  'score-percent',
  'score-x',
  ...Array.from({ length: 10 }, (_, d) => `scoreentry-${d}`),
  // HUD
  'scorebar-bg',
  'scorebar-colour',
  'play-skip',
  'section-pass',
  'section-fail',
  'ready',
  'count3',
  'count2',
  'count1',
  'go',
];

const SAMPLE_SETS = ['normal', 'soft', 'drum'] as const;
const HIT_SOUNDS = [
  'hitnormal',
  'hitwhistle',
  'hitfinish',
  'hitclap',
  'slidertick',
  'sliderslide',
  'sliderwhistle',
] as const;

/** Sounds, by name (the files are `<name>.wav`). */
export const SKIN_SOUNDS: readonly string[] = [
  ...SAMPLE_SETS.flatMap((set) => HIT_SOUNDS.map((name) => `${set}-${name}`)),
  'spinnerspin',
  'spinnerbonus',
  'combobreak',
  'sectionpass',
  'sectionfail',
  'failsound',
  'applause',
  'readys',
  'count3s',
  'count2s',
  'count1s',
  'gos',
  'nightcore-kick',
  'nightcore-clap',
  'nightcore-hat',
  'nightcore-finish',
];

/** Sounds that are intentionally silent, as in most skins. */
export const SILENT_SOUNDS: readonly string[] = [
  ...SAMPLE_SETS.flatMap((set) => [`${set}-sliderslide`, `${set}-sliderwhistle`]),
  'drum-slidertick',
  'failsound',
  'applause',
  'readys',
  'count3s',
  'count2s',
  'count1s',
  'gos',
];

/** Elements that must not be in a built-in skin (see the file comment). */
export const EXCLUDED_ELEMENTS: readonly string[] = [
  'sliderstartcircle',
  'sliderstartcircleoverlay',
  'spinner-background',
  'spinner-circle',
  'spinner-metre',
  'cursormiddle',
  'scorebar-ki',
  'scorebar-kidanger',
  'scorebar-kidanger2',
  'scorebar-marker',
];

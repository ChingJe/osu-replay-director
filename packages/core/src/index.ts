// The public API of @ord/core: what the server, the renderer and the desktop
// shell use. Modules inside the package (and the package's own tests) import
// each other directly.
export * from './types.ts';
export * from './beatmap/types.ts';
export { BeatmapParseError, parseBeatmap } from './beatmap/parser.ts';
export * from './skin/skin-ini.ts';
export { fileIndexKey, foldName } from './file-names.ts';
export type * from './api.ts';
export {
  DEFAULT_SKIN_ID,
  LOCAL_SOURCES,
  builtinSkinId,
  formatLibraryId,
  isIpcChannel,
  isIpcEventName,
  isMd5Hex,
  ordUrl,
  parseLibraryId,
  replayUrl,
} from './api.ts';

export * from './rules/difficulty.ts';
export type * from './objects/types.ts';
export { PLAYFIELD_CENTRE, PLAYFIELD_HEIGHT, PLAYFIELD_WIDTH } from './objects/playfield.ts';
export { processBeatmap } from './objects/process.ts';
export { pathAngleAt } from './objects/slider-path.ts';
export {
  sliderProgressAt,
  sliderReverseArrowAngle,
  sliderStackedPositionAtProgress,
} from './objects/slider.ts';
export { comboColourOf, resolveComboColours } from './objects/combo.ts';

export * from './rules/mods.ts';
export type * from './rules/types.ts';
export * from './rules/results.ts';
export {
  approximateMods,
  createRules,
  replayRulesOptions,
  unsupportedMods,
  unverifiedMods,
} from './rules/create.ts';
export { accuracy } from './rules/stable/scoring.ts';
export type * from './game/types.ts';
export { Game, createGame, skipTargetTime } from './game/game.ts';
export { framesFromInputs } from './game/frames.ts';
export { beatmapEndTime } from './game/playback.ts';
export { framesWithUpdates } from './game/updates.ts';
export type { FrameIterator, FrameSequence } from './game/updates.ts';
export { generateAutoInputs } from './auto/auto.ts';
export { AUTO_CURSOR_STYLES, AUTO_KEY_STYLES, normalizeAutoCursor } from './auto/auto-cursor.ts';
export type { AutoCursorOptions, AutoCursorStyle, AutoKeyStyle } from './auto/auto-cursor.ts';
export { PRESS_REACH as NATURAL_PRESS_REACH } from './auto/natural/aim.ts';
export { SLACK_MEAN as NATURAL_SLACK_MEAN } from './auto/natural/style.ts';
export {
  NATURAL_PRESETS,
  NATURAL_PRESET_IDS,
  naturalAnticipation,
  sameNaturalTuning,
  withNaturalAnticipation,
} from './auto/natural-presets.ts';
export type { NaturalPresetId } from './auto/natural-presets.ts';
export {
  NATURAL_TUNING_DEFAULTS,
  NATURAL_TUNING_PLAYERS,
  NATURAL_TUNING_RANGES,
  NATURAL_WAIT_KINDS_PLAYERS,
  normalizeNaturalTuning,
} from './auto/natural-tuning.ts';
export type { NaturalTuning, NaturalTuningScalar } from './auto/natural-tuning.ts';
export type * from './replay/types.ts';
export { parseOsr } from './replay/osr.ts';
export { ReplayParseError } from './replay/reader.ts';
export { replayFrames } from './replay/frames.ts';
export { assistedFrames } from './assist/assist.ts';
export type * from './hud/play-record.ts';
export { recordPlay } from './hud/play-record.ts';
export type * from './hud/key-record.ts';
export { autoKeyFrames, keyOverlayFrames, recordKeys } from './hud/key-record.ts';
export { countsAt, keyStateAt, recentHits, unstableRate } from './hud/hud-values.ts';

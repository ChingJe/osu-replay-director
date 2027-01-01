/**
 * The entry for what the commands on a folder of styles need besides its format: the guide, the
 * files of a new folder and, for the command that draws a folder in a hidden window of its own,
 * the made-up data and the states a style is drawn in. It is an entry of its own so that the main
 * window, the export window, the workers and the main process, which import the package's main
 * entry or the format entry, do not carry any of it.
 */

/** @internal The test of the command line holds the guide to the commands. */
export { guideText } from './guide.ts';
/** @internal The tests go through every look there is. */
export { builtinLookNames } from '../layout-presets/builtin-layout-presets.ts';
export { newFolder, newFolderFromPreset } from './new-folder.ts';
export { cardValues, hudCursor, hudPlay, momentsOf } from './look-request.ts';
export type { LookRequest } from './look-request.ts';
export { checkTextBoxes } from './frame-text-boxes.ts';
export { previewCases } from './preview-cases.ts';
export { previewFindings, shrinkFloors } from './preview-findings.ts';
export { fromPreviewJson, toPreviewJson } from './preview-json.ts';
export { lookPreviewStyles, singlePreviewStyle } from './preview-styles.ts';
export type { PreviewStyleInput } from './preview-styles.ts';
export { styleWarnings } from './style-warnings.ts';

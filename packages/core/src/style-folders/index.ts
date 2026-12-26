/**
 * The entry for the format of a folder of styles: reading and checking `layout.json`, and turning
 * a look folder into a layout preset and back. The server reads and packs folders with it. The
 * commands' own material (the guide, the files of a new folder, the made-up data and states a
 * style is drawn in) is a second entry, `style-commands`, so that nothing of it is carried by what
 * imports this one.
 */

export { readLayoutFile, shapeOfLayout } from './layout-file.ts';
export type { FolderStyleChoice, LayoutFile } from './layout-file.ts';
/** @internal The tests write a layout.json by hand. */
export { STYLE_FOLDER_FORMAT, STYLE_FOLDER_FORMAT_VERSION } from './layout-file.ts';
export { checkFolderLayout, layoutWarnings } from './layout-check.ts';
export { lookFolderToPreset, presetToLookFolder, styleIdsByRole } from './layout-convert.ts';
export type { FolderStyle } from './layout-convert.ts';
export { styleJsonText } from './style-json-text.ts';
export { elementName, sceneName, unheldSentence } from './unheld-names.ts';
export {
  GUIDE_FILE_NAME,
  LAYOUT_FILE_NAME,
  SCHEMA_FOLDER_NAME,
  VALUES_FILE_NAME,
  allRoles,
  folderRole,
  roleFolder,
} from './names.ts';

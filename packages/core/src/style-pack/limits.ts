/**
 * The limits of a style pack: what an archive, its `style.json` and the picture a frame draws
 * may hold. A pack beyond any of them is refused whole at install, never cut.
 */
export const STYLE_PACK_LIMITS = Object.freeze({
  /** The `.ordstyle` file, bytes. */
  zipBytes: 20 * 1024 * 1024,
  /** All entries unpacked, bytes. */
  unpackedBytes: 64 * 1024 * 1024,
  /** Entries of the archive. */
  entries: 64,
  /** `style.json`, bytes. */
  jsonBytes: 256 * 1024,
  /** The preview picture's longest sides, pixels. */
  previewWidth: 640,
  previewHeight: 360,
  images: 32,
  imageSide: 4096,
  imageBytes: 8 * 1024 * 1024,
  fonts: 4,
  fontBytes: 4 * 1024 * 1024,
  nodes: 500,
  depth: 16,
  repeatMax: 200,
  /** The shapes one frame may expand to (`repeat` multiplies its item's shapes). */
  primitives: 2000,
  params: 32,
  vars: 64,
  keyframeSets: 32,
  keyframesPerSet: 16,
  animationsPerNode: 8,
  expressionChars: 512,
  expressionTokens: 200,
  expressionDepth: 32,
  /** A text a frame draws, characters. */
  textChars: 200,
  /** A text that wraps, and a `template` parameter, characters. */
  wrappedTextChars: 2000,
  /** A text an expression gives (a function's result, a join), characters; a longer one is cut. */
  textValueChars: 2000,
  /** Items of the longer list values (see `LIST_FIELDS`). */
  modListItems: 32,
  /** The key presses `keys.presses` lists: the newest of the last 10 seconds. */
  keyPresses: 400,
  leaderboardRows: 100,
  /** Sections of the strain graph `strains` lists (the first of a longer map). */
  strainSections: 4000,
  /** The states a list's record of changes holds (`leaderboardMoments`); later changes are not recorded. */
  historyStates: 1000,
  /** The most candidates `pick()` takes. */
  pickCandidates: 32,
  /** The most words `initials()` takes. */
  initialsMax: 8,
  shadowBlur: 32,
  nameChars: 40,
  authorChars: 80,
  licenseChars: 80,
  descriptionChars: 300,
  noticeChars: 500,
  helpChars: 160,
  /** The pack's natural box, reference pixels. */
  boxWidth: 3840,
  boxHeight: 2160,
  /** How many errors an install lists. */
  errorsShown: 20,
});

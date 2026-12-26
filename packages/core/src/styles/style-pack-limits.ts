/**
 * The limits of a style pack. Beyond a limit of its files a pack is refused whole at install;
 * beyond `frameNodes`, `framePoints` or `frameWork` the element is left out of that frame.
 * Names: a count is the plural of what it counts; a size is the thing and its unit, or alone in px.
 */

/** One limit: its value, the unit of a size (none for a count), and what it limits. */
export interface LimitInfo {
  value: number;
  unit?: string;
  description: string;
}

function count(value: number, description: string): LimitInfo {
  return { value, description };
}

function size(value: number, unit: string, description: string): LimitInfo {
  return { value, unit, description };
}

const MIB = 1024 * 1024;

/** The characters of a text one unit of work stands for, by function (100 for the rest). */
export const TEXT_CHARS_PER_UNIT: Readonly<Record<string, number>> = Object.freeze({
  countUp: 3,
  initials: 15,
  ellipsis: 15,
  slice: 20,
  length: 50,
  initial: 50,
});

/**
 * The items of a list that `indexOf`, or `take` with a field past the items it gives, looks through
 * for one unit.
 */
export const SCANNED_ITEMS_PER_UNIT = 16;

/** The characters of each text that `==` and `!=` compare for one unit. */
export const COMPARED_CHARS_PER_UNIT = 1600;

/** The ms of the cursor's past that a call of `cursorSmooth` averages for one unit (rounded up). */
export const CURSOR_SMOOTH_MS_PER_UNIT = 8;

const CHARS_BY_FUNCTION = Object.entries(TEXT_CHARS_PER_UNIT)
  .map(([name, chars]) => `\`${name}\` ${chars}`)
  .join(', ');

/** Every limit with its note, by name. */
export const STYLE_PACK_LIMIT_INFO = Object.freeze({
  zipBytes: size(20 * MIB, 'bytes', 'The `.ordstyle` file.'),
  unpackedBytes: size(64 * MIB, 'bytes', 'All entries of the archive unpacked, together.'),
  entries: count(64, 'Entries of the archive.'),
  jsonBytes: size(512 * 1024, 'bytes', 'The `style.json` file of a pack of format version 6.'),
  jsonBytesBefore6: size(
    256 * 1024,
    'bytes',
    'The `style.json` file of a pack of format version 1 to 5.',
  ),
  licenseBytes: size(256 * 1024, 'bytes', 'The `LICENSE.txt` file.'),
  previewWidth: size(640, 'px', 'Width of the preview picture.'),
  previewHeight: size(360, 'px', 'Height of the preview picture.'),
  images: count(32, 'Images in the archive.'),
  imageSide: size(4096, 'px', 'The longest side of an image.'),
  imageBytes: size(8 * MIB, 'bytes', 'One image file.'),
  fonts: count(4, 'Fonts in the archive.'),
  fontBytes: size(4 * MIB, 'bytes', 'One font file.'),
  nodes: count(500, 'Nodes of the pack’s tree.'),
  depth: count(16, 'Levels of nesting of the tree.'),
  repeatItems: count(200, 'The items a `repeat` draws, and the most its `max` may be.'),
  primitives: count(
    2000,
    'The shapes one frame may expand to (a `repeat` multiplies the shapes of its item).',
  ),
  edges: count(
    2000,
    'The edges (`outlineEdge`) one frame may expand to, counted apart from shapes.',
  ),
  frameNodes: count(
    50_000,
    'The nodes one frame draws, each time it draws one (a group that holds texts with `endBefore` is drawn again for them); an element that would draw more is not drawn.',
  ),
  framePoints: count(
    200_000,
    'The points of all the polygons one frame draws, each counting one more for every item of a list and every 100 characters of a text (rounded up; fewer for the text functions that do more with each: ' +
      CHARS_BY_FUNCTION +
      ') its calls and `+` read. A `slice` of a list and `take` count the items they give; the list `indexOf` looks through, and the rest of it past what `take` with a field gives, count one for every ' +
      SCANNED_ITEMS_PER_UNIT +
      ' items, and `==` and `!=` one for every ' +
      COMPARED_CHARS_PER_UNIT.toLocaleString('en-US') +
      ' characters of the texts they compare (not rounded). The `length` of a list and what variables read count nothing here (variables count towards `frameWork`). An element that would draw more is not drawn.',
  ),
  frameWork: count(
    200_000,
    'What everything one frame works out (properties, variables, repeats, follow options, keyframes) reads, counted as for `framePoints`, and each call of `cursorSmooth` one for every ' +
      CURSOR_SMOOTH_MS_PER_UNIT +
      ' ms it averages (rounded up); what the points of polygons read counts there instead. A frame that would read more is not drawn.',
  ),
  params: count(32, 'Parameters of the pack.'),
  vars: count(64, 'Variables of the pack.'),
  keyframeSets: count(32, 'Sets of keyframes of the pack.'),
  keyframesPerSet: count(16, 'Keyframes in one set.'),
  animationsPerNode: count(8, 'Animations on one node.'),
  expressionChars: size(512, 'characters', 'One expression.'),
  expressionTokens: count(200, 'Tokens (names, numbers, operators) of one expression.'),
  expressionDepth: count(32, 'Levels of nesting (brackets, calls) of one expression.'),
  textChars: size(200, 'characters', 'A text a frame draws.'),
  wrappedTextChars: size(2000, 'characters', 'A text that wraps, and a `template` parameter.'),
  textValueChars: size(
    2000,
    'characters',
    'A text an expression gives (a function’s result, a join); a longer one is cut.',
  ),
  mods: count(32, 'The mods `play.modList` lists.'),
  captionParts: count(
    24,
    'The runs `caption.parts` lists; the rest of a longer caption is left out.',
  ),
  keyPresses: count(
    400,
    'The key presses `keys.presses` and `keys.usedPresses` list: the newest of the last 10 seconds.',
  ),
  hitErrorBins: count(21, 'The bins `hitError.bins` lists: the distribution of the hits so far.'),
  leaderboardRows: count(
    101,
    'The rows `leaderboard.rows` lists: the website’s scores (100 at most) and the player’s own row.',
  ),
  followRows: count(
    50,
    'The most rows the window of a leaderboard that follows the play may have (the `rows` of `follow`).',
  ),
  strainSections: count(
    4000,
    'Sections of the strain graph `strains` lists (the first of a longer map).',
  ),
  strainCurvePoints: count(
    600,
    'Points of `beatmap.strainCurve`: a longer curve is thinned evenly, keeping the highest section of each stretch and the two ends (at most two more).',
  ),
  sceneMonths: count(600, 'The months `player.monthlyPlays` lists: the newest.'),
  sceneTicks: count(12, 'The ticks `player.monthlyPlays.ticks` lists.'),
  sceneYears: count(12, 'The years `player.monthlyPlays.years` lists.'),
  sceneTopPlays: count(
    101,
    'The rows `online.topPlays` lists: the player’s best scores (100 at most) and this play.',
  ),
  leaderboardRowMods: count(
    3232,
    'The mods `leaderboard.rowMods` lists: up to 32 for each of the rows; a row’s mods beyond that are not listed.',
  ),
  sceneTopPlayMods: count(3232, 'The mods `online.topPlays.mods` lists: up to 32 for each row.'),
  historyStates: count(
    5000,
    'The states the record of a moving list’s changes holds; later changes are not recorded.',
  ),
  pickCandidates: count(32, 'The most candidates `pick()` takes.'),
  matchCases: count(32, 'The most key and result pairs `match()` takes.'),
  initialsWords: count(8, 'The most words `initials()` takes.'),
  bins: count(200, 'The most bins `bins()` cuts a list into.'),
  separatorChars: size(2, 'characters', 'The separator `thousands()` puts between thousands.'),
  shadowBlur: size(32, 'px', 'The blur of a shadow.'),
  textBleed: size(64, 'px', 'The room a text keeps round its glyphs for its shadow.'),
  outlineWidth: size(32, 'px', 'The width of a text’s outline.'),
  glowBlur: size(64, 'px', 'The blur of a text’s glow.'),
  imageBlur: size(64, 'reference px', 'The blur of an image.'),
  blurredImages: count(4, 'Images with a `blur`: each costs a filter pass of the frame.'),
  nameChars: size(40, 'characters', 'The pack’s name.'),
  authorChars: size(80, 'characters', 'The pack’s author.'),
  licenseChars: size(80, 'characters', 'The pack’s license.'),
  descriptionChars: size(300, 'characters', 'The pack’s description.'),
  noticeChars: size(500, 'characters', 'The pack’s notice.'),
  helpChars: size(160, 'characters', 'The help text of a parameter.'),
  boxWidth: size(3840, 'reference px', 'Width of the pack’s natural box.'),
  boxHeight: size(2160, 'reference px', 'Height of the pack’s natural box.'),
  errors: count(20, 'How many errors an install lists.'),
});

/** The range a text's `lineHeight` may have, in sizes of the font (the schema states the same). */
export const LINE_HEIGHTS = Object.freeze({ min: 0.8, max: 3 });

/** The strength of a text's glow: how many layers it is drawn in (the default is 2). */
export const GLOW_STRENGTHS = Object.freeze({ min: 1, max: 3, default: 2 });

/** The value of each limit (`STYLE_PACK_LIMIT_INFO` without the notes). */
export const STYLE_PACK_LIMITS = Object.freeze(
  Object.fromEntries(
    Object.entries(STYLE_PACK_LIMIT_INFO).map(([name, info]) => [name, info.value]),
  ) as { readonly [K in keyof typeof STYLE_PACK_LIMIT_INFO]: number },
);

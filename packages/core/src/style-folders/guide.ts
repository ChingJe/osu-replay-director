/**
 * `GUIDE.md`, the page a folder of styles starts with: how to change the files, check them and
 * draw them, the mistakes that are made most, and where the values and limits are. It is written
 * for anybody who makes a style, by hand or with anything that helps, and names no product.
 *
 * Nothing in it can go stale: the commands are the ones `cli.ts` of the desktop package reads (a
 * test there holds the two together), the examples are run through the validator when the page is
 * made, the table of mistakes is the validator's own answers to them, and the limits and the boxes
 * are read from the tables the program checks against.
 */

import { STRUCTURE_IDS } from '../edit/structure-tracks.ts';
import { CATEGORY_GROUPS } from '../edit/element-tracks.ts';
import { copyData } from '../field-checks.ts';
import { builtinLookNamesForText } from '../layout-presets/builtin-layout-presets.ts';
import { STYLE_PACK_LIMIT_INFO } from '../styles/style-pack-limits.ts';
import { OPERATORS_TEXT } from '../style-packs/catalogue-functions.ts';
import { validateStylePack } from '../style-packs/validate.ts';
import { BUILTIN_PACKS } from '../style-packs/builtin/index.ts';
import { LAYOUT_BOXES } from '../style-packs/builtin/sets/geometry.ts';
import type { SetElementType } from '../style-packs/builtin/sets/geometry.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../style-packs/types.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { SAMPLE_SCENE_DATA } from '../scenes/sample-scene-data.ts';
import { sceneText } from '../scenes/scene-data.ts';
import { thumbnailData } from '../thumbnail/thumbnail-data.ts';
import type { SceneField } from '../scenes/scene-data.ts';
import { SCENE_GENERAL_VALUES } from '../style-packs/scene-names.ts';
import type { Value } from '../style-packs/run/values.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { REFERENCE_FRAMES } from '../styles/reference-frame.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { BOARD_DATA_KEYS, BOARD_SCORES_FROM_KEY } from '../widgets/board-query.ts';
import { DEFAULT_LEADERBOARD_ORDER } from '../widgets/leaderboard-order.ts';
import { DEFAULT_LEADERBOARD_SIZE } from '../widgets/leaderboard-size.ts';
import { statesOf } from './card-states.ts';
import { placingLines, RECIPES, recipeLines } from './guide-recipes.ts';
import type { Recipe } from './guide-recipes.ts';
import { PACK_STATES } from './hud-states.ts';
import { CARD_PICKED, THUMBNAIL_PICKED, hudPreviewValues, noDataNames } from './preview-cases.ts';
import { thumbnailStates } from './thumbnail-states.ts';
import {
  GUIDE_FILE_NAME,
  LAYOUT_FILE_NAME,
  LOOK_ELEMENT_TYPES,
  SCHEMA_FOLDER_NAME,
  VALUES_FILE_NAME,
} from './names.ts';

/** The executable's name in the commands the page shows. */
const GUIDE_COMMAND = 'osu-replay-director';

type Json = Record<string, unknown>;

/** The smallest style that passes every check: a score drawn as one text. */
export function minimalStyle(): Json {
  return {
    $schema: `${SCHEMA_FOLDER_NAME}/style.schema.json`,
    format: 'osu-replay-director/style',
    formatVersion: STYLE_PACK_FORMAT_VERSION,
    id: 'mine:score.simple',
    type: 'score',
    name: 'Simple score',
    version: '1.0.0',
    author: 'Your name',
    license: 'CC0-1.0',
    box: { width: 240, height: 64, resize: 'scale' },
    place: { x: 1156, y: 38 },
    root: [{ type: 'text', id: 'value', text: '{score}', size: 40, colour: 'theme.text' }],
  };
}

/**
 * A style with a picture and two options: the picture is listed in `assets` and drawn by an
 * `image` node, and the options (`params`) are read with `var(--key)`. `images/badge.png` is the
 * file it needs. It is run through the validator when the page is made.
 */
export function styleWithParts(): Json {
  const style = minimalStyle();
  style.id = 'mine:score.badge';
  style.name = 'Score with a badge';
  style.box = { width: 320, height: 64, resize: 'scale' };
  style.assets = { badge: { file: 'images/badge.png' } };
  style.params = [
    { key: 'tint', kind: 'colour', label: 'Number colour', default: '#ffffff' },
    {
      key: 'size',
      kind: 'number',
      label: 'Number size',
      default: 40,
      min: 20,
      max: 60,
      step: 2,
      unit: 'px',
    },
  ];
  style.root = [
    { type: 'image', id: 'badge', src: 'badge', x: 0, y: 0, width: 64, height: 64 },
    {
      type: 'text',
      id: 'value',
      text: '{score}',
      x: 76,
      y: 8,
      size: 'var(--size)',
      colour: 'var(--tint)',
    },
  ];
  return style;
}

/**
 * A card in short: the results card with the score, the accuracy, the combo and the pp, the score
 * fading in as the card comes in. It shows `scene`, `vars`, `keyframes` and an animation.
 */
export function minimalCard(): Json {
  return {
    $schema: `${SCHEMA_FOLDER_NAME}/style.schema.json`,
    format: 'osu-replay-director/style',
    formatVersion: STYLE_PACK_FORMAT_VERSION,
    id: 'mine:results.simple',
    type: 'results',
    name: 'Simple results',
    version: '1.0.0',
    author: 'Your name',
    license: 'CC0-1.0',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 6000, in: 500, out: 400 },
    vars: { pp: "play.pp.text ?? 'no pp'" },
    keyframes: { 'fade-in': { '0%': { opacity: 0 }, '100%': { opacity: 1 } } },
    root: [
      {
        type: 'text',
        id: 'title',
        text: '{beatmap.title.text}',
        x: 120,
        y: 120,
        size: 56,
        colour: 'theme.text',
      },
      {
        type: 'text',
        id: 'score',
        text: '{play.score.text}',
        x: 120,
        y: 220,
        size: 120,
        colour: 'theme.accent',
        animations: [
          { keyframes: 'fade-in', on: 'scene.enter', duration: 600, easing: 'out-quint' },
        ],
      },
      {
        type: 'text',
        id: 'facts',
        text: '{play.accuracy.text} · {play.maxCombo.text} · {var(--pp)}',
        x: 120,
        y: 380,
        size: 48,
        colour: 'theme.text',
      },
    ],
  };
}

/** The style a recipe is checked and drawn in: the smallest style, of the recipe's type and box. */
export function recipeStyle(recipe: Recipe): Json {
  return {
    ...minimalStyle(),
    id: `mine:${recipe.type}.recipe`,
    type: recipe.type,
    name: 'Recipe',
    box: { ...recipe.box, resize: 'scale' },
    ...copyData(recipe.parts),
  };
}

/** Throws when an example of the page is not one the check accepts. */
function checkExamples(): void {
  const examples: [Json, string[]][] = [
    [minimalStyle(), ['style.json']],
    [styleWithParts(), ['style.json', 'images/badge.png']],
    [minimalCard(), ['style.json']],
    ...RECIPES.map((recipe): [Json, string[]] => [recipeStyle(recipe), ['style.json']]),
  ];
  for (const [example, files] of examples) {
    const result = validateStylePack(example, files);
    if (!result.ok) {
      const error = result.errors[0]!;
      throw new Error(`An example of the guide is refused: ${error.path}: ${error.message}`);
    }
  }
}

/** One mistake: what is done wrong to the smallest style, and what to do instead. */
interface Mistake {
  what: string;
  /** Makes the mistake in a copy of the smallest style. */
  make(style: Json): void;
  fix: string;
}

const MISTAKES: readonly Mistake[] = [
  {
    what: 'A property is misspelled (`color` for `colour`)',
    make: (style) => {
      (style.root as Json[])[0]!.color = '#ffffff';
    },
    fix: `Use the name ${SCHEMA_FOLDER_NAME}/style.schema.json lists; every object takes only the keys it lists.`,
  },
  {
    what: 'A value is read that does not exist (`{scor}`)',
    make: (style) => {
      (style.root as Json[])[0]!.text = '{scor}';
    },
    fix: `Take the name from ${VALUES_FILE_NAME}; a name is checked against the element's own type.`,
  },
  {
    what: 'A colour is written as a word (`red`)',
    make: (style) => {
      (style.root as Json[])[0]!.colour = 'red';
    },
    fix: 'Write `#rrggbb`, a role of the theme such as `theme.accent`, or a parameter.',
  },
  {
    what: 'The id says another type than `type`',
    make: (style) => {
      style.id = 'mine:combo.simple';
    },
    fix: 'The id is `namespace:type.name`; the type in it must be the one in `type`.',
  },
  {
    what: 'The id is in the application’s own namespace',
    make: (style) => {
      style.id = 'builtin:score.simple';
    },
    fix: 'Use a namespace of your own (`mine`, your name…).',
  },
  {
    what: 'A property needs a newer `formatVersion` than the style says',
    make: (style) => {
      style.formatVersion = 2;
      (style.root as Json[])[0]!.overflow = 'ellipsis';
    },
    fix: 'Raise `formatVersion` to the version the message names.',
  },
  {
    what: 'A style for vertical videos in an older `formatVersion`',
    make: (style) => {
      style.formatVersion = 4;
      style.orientation = 'vertical';
    },
    fix: 'Raise `formatVersion` to 5.',
  },
  {
    what: 'The version is not three numbers (`1`)',
    make: (style) => {
      style.version = '1';
    },
    fix: 'Write it as `1.0.0`.',
  },
  {
    what: "The two sides of `??` are of two types (`{score ?? 'none'}`)",
    make: (style) => {
      (style.root as Json[])[0]!.text = "{score ?? 'none'}";
    },
    fix: "Both sides must be of one type: write the number as a text first (`{fixed(score, 0) ?? 'none'}`).",
  },
  {
    what: 'A file is in the style but nothing uses it',
    make: () => {},
    fix: 'List every picture in `assets` and every font in `fonts` (see the second example), or take the file away.',
  },
];

/** The first problem the validator gives a style, as `path: message`. */
function firstProblem(style: Json, files: readonly string[]): string {
  const result = validateStylePack(style, files);
  if (result.ok) throw new Error('A mistake of the guide is not refused any more.');
  const error = result.errors[0]!;
  return `${error.path}: ${error.message}`;
}

/** The rows of the table of mistakes: the mistake, what the check says of it, what to do. */
export function mistakeRows(): { what: string; says: string; fix: string }[] {
  return MISTAKES.map((mistake) => {
    const style = copyData(minimalStyle());
    mistake.make(style);
    const unused = mistake.what.startsWith('A file is in the style');
    const says = firstProblem(style, unused ? ['style.json', 'images/spare.png'] : ['style.json']);
    return { what: mistake.what, says, fix: mistake.fix };
  });
}

const code = (text: string): string => `\`${text}\``;

function frameSize(shape: FrameShape): string {
  const { width, height } = REFERENCE_FRAMES[shape];
  return `${width} × ${height}`;
}

function table(head: string[], rows: string[][]): string {
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

/** The ids of the tracks a look always makes. */
const MADE_TRACKS = Object.values(STRUCTURE_IDS).map(code).join(', ');
/** The ids of the folders of tracks a look may make. */
const MADE_FOLDERS = Object.values(CATEGORY_GROUPS)
  .map(({ id }) => code(id))
  .join(', ');

/** The size limits a person meets, from the tables the check reads. */
const LIMITS: readonly (keyof typeof STYLE_PACK_LIMIT_INFO)[] = [
  'entries',
  'jsonBytes',
  'jsonBytesBefore6',
  'images',
  'imageSide',
  'imageBytes',
  'fonts',
  'fontBytes',
  'nodes',
  'nameChars',
  'previewWidth',
  'previewHeight',
];

function limitRows(): string[][] {
  return LIMITS.map((name) => {
    const info = STYLE_PACK_LIMIT_INFO[name];
    return [code(name), `${info.value}${'unit' in info ? ` ${info.unit}` : ''}`, info.description];
  });
}

/**
 * Where each element is when `layout.json` gives it no `box`: the place and size the style itself
 * has (`place` and `box` in `style.json`; here the built-in style of that type), and where the
 * built-in Arc look puts it.
 */
function boxRows(): string[][] {
  return LOOK_ELEMENT_TYPES.map((type) => {
    const own = BUILTIN_PACKS.find((pack) => pack.manifest.type === type)?.manifest;
    const arc = type in LAYOUT_BOXES ? LAYOUT_BOXES[type as SetElementType] : null;
    return [
      code(type),
      own === undefined
        ? 'the skin’s own place (no style of a folder draws it)'
        : `${own.place.x}, ${own.place.y}, ${own.box.width} × ${own.box.height}`,
      arc === null ? '-' : `${arc.x}, ${arc.y}, ${arc.width} × ${arc.height}`,
    ];
  });
}

/** A made-up value as a cell of the guide's table. */
function cell(value: Value | undefined): string {
  if (value === null || value === undefined) return 'no value';
  if (Array.isArray(value)) return `${value.length} rows`;
  if (typeof value === 'string') return value === '' ? 'empty text' : code(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return 'a value';
}

/** The values of a play the table of the element previews shows. */
const HUD_TABLE_NAMES: readonly string[] = [
  'combo',
  'combo.max',
  'beatmap.maxCombo',
  'score',
  'accuracy',
  'accuracy.text',
  'grade',
  'pp',
  'stars.text',
  'hp',
  'count.miss',
  'player.name',
  'leaderboard.rows',
  'leaderboard.liveRank',
];

/** The table of the made-up values every element is drawn with, one column for each state. */
function hudPreviewTable(): string {
  const states = hudPreviewValues();
  return table(
    ['Value', ...states.map((state) => code(state.name))],
    HUD_TABLE_NAMES.map((name) => [code(name), ...states.map((state) => cell(state.values[name]))]),
  );
}

/** The scene values the table of the card previews shows. */
const CARD_TABLE_FIELDS: readonly SceneField[] = [
  'player.name',
  'player.globalRank',
  'beatmap.title',
  'beatmap.maxCombo',
  'play.score',
  'play.accuracy',
  'play.maxCombo',
  'play.pp',
  'play.grade',
  'play.mods',
];

/** The table of the made-up play a card is drawn with, one column for each state. */
function cardPreviewTable(): string {
  const states = statesOf({ type: 'results' } as StylePackManifest);
  const ordinary = states.find((state) => state.time === 'settle');
  const columns: [string, (typeof states)[number] | undefined][] = [
    ['start, ordinary', ordinary],
    ...CARD_PICKED.map(([pattern, name]): [string, (typeof states)[number] | undefined] => [
      name,
      states.find((state) => pattern.test(state.name)),
    ]),
  ];
  const shown = columns.filter(
    (entry): entry is [string, (typeof states)[number]] => entry[1] !== undefined,
  );
  return table(
    ['Value', ...shown.map(([name]) => code(name))],
    CARD_TABLE_FIELDS.map((field) => [
      code(`${field}.text`),
      ...shown.map(([, state]) => cell(sceneText(state.data, field))),
    ]),
  );
}

/** The caption the thumbnail writes in the state of the previews `name`, as written (no braces). */
function thumbnailCaption(name: string): string {
  const from = THUMBNAIL_PICKED.find(([, to]) => to === name)?.[0];
  const state = thumbnailStates().find((entry) => entry.name === from);
  if (state === undefined) throw new Error(`No thumbnail state is previewed as ${name}`);
  return (thumbnailData(state.facts, {}).values.caption ?? '').replace(/[{}]/g, '');
}

/** The option keys the states set when a style has an option of that key. */
function stateOptionKeys(): string[] {
  const keys = new Set<string>(['listMode']);
  for (const state of PACK_STATES) {
    if (state.extreme === true) continue;
    for (const key of Object.keys(state.params ?? {})) keys.add(key);
  }
  return [...keys];
}

/** The element types a style that scales is stretched for, and those that keep its proportions. */
function sizingOf(kind: 'uniform' | 'free'): string {
  return LOOK_ELEMENT_TYPES.filter((type) => ELEMENT_TYPE_INFO[type].sizing === kind)
    .map(code)
    .join(', ');
}

/** The section on the made-up data the previews are drawn from. */
function previewDataLines(): string[] {
  const after = PACK_STATES.find((state) => state.name === 'after-break');
  const events = Object.keys(after?.events ?? {})
    .map(code)
    .join(' and ');
  return [
    '## The made-up data of the previews',
    '',
    `Every element is drawn in these states with the values below (the moment is ${code('time')} 10 s into the play, except at the start). A value with no value is drawn as the style draws a missing value. The states of one type (a leaderboard that follows the play, the ends of a strain graph…) change only what they are named for.`,
    '',
    hudPreviewTable(),
    '',
    `- ${code('combo-break')} is just after a miss that broke the combo: the events ${events} happened 100 ms before.`,
    `- ${code('no-data')} has neither the website’s data nor the pp calculation: ${noDataNames().map(code).join(', ')} have no value.`,
    `- The made-up cursor goes round a circle from 7 s to 8.2 s, stops until 9.4 s, then goes fast back and forth up to 10 s. A style that reads it (${code('cursor.x')}, ${code('cursor.y')}, ${code('cursorSmooth')}) is also drawn in ${code('cursor-circle')} (7.4 s) and ${code('cursor-stop')} (9.2 s).`,
    `- ${code('cjk-names')} has names with spaces and brackets but no Chinese, Japanese or Korean for an element: what an element reads by name is an osu! player name, which is plain ASCII. The titles, artist, difficulty and creator in those scripts are read by the cards and the thumbnail.`,
    `- When a style has an option with one of the keys ${stateOptionKeys().map(code).join(', ')}, the states of its type set it to what they show (a leaderboard drawn at the top of its list and following the play, the hit error panel off…).`,
    '',
    'A card is drawn from one made-up play (the texts as the cards write them):',
    '',
    cardPreviewTable(),
    '',
    `- ${code('no-data')} for a card is the play without the osu! API: the player’s and the beatmap’s website data (ranks, pp of the profile, play counts, status, best scores) has no value; what the replay and the pp calculation give is there.`,
    `- ${code('start')} is the moment the card comes in (time 0 of the card) and ${code('ordinary')} the moment it has settled.`,
    `- ${code('heavy-mods')} is eight mods that can be played together, with a speed of their own written after DT, under the grade S: on the results card the row of mods stands on the grade, and on the beatmap card the figures are those the mods changed, beside the figures before them.`,
    `- The thumbnail is drawn from the facts of the same kinds of play: ${code('ordinary')}, ${code('no-data')} (the beatmap alone), ${code('long-names')}, ${code('big-numbers')}, ${code('cjk-names')}, ${code('heavy-mods')}, ${code('long-caption')} and ${code('failed')}. The caption beside the big grade is ${code(thumbnailCaption('heavy-mods'))} in ${code('heavy-mods')} and ${code(thumbnailCaption('long-caption'))} in ${code('long-caption')}, the same mods with 999 misses under the grade A: a long caption, the longest of the extreme data.`,
    '',
  ];
}

/** The sections on expressions, animations and the option names the application reads. */
function expressionLines(): string[] {
  const boardKeys = [...BOARD_DATA_KEYS, BOARD_SCORES_FROM_KEY].map(code).join(', ');
  return [
    '## Expressions',
    '',
    `In a ${code('text')}, what is in braces is an expression and the rest is written as it is (${code("'{combo}x'")}). Any other property that takes a value may be a whole expression, written without braces (${code("'box.width - 16'")}).`,
    '',
    `- ${OPERATORS_TEXT} The same list opens Functions in ${code(VALUES_FILE_NAME)}.`,
    `- Literals: numbers, with a unit if wanted (${code('300ms')}, ${code('2s')}, ${code('90deg')}, ${code('50%')} is 0.5), texts in single quotes (${code("'none'")}), colours (${code('#rrggbb')}), ${code('true')}, ${code('false')} and ${code('null')}.`,
    `- ${code('var(--name)')} reads an option (${code('params')}) or a variable (${code('vars')}); ${code('theme.*')} reads the theme; the functions are listed in ${code(VALUES_FILE_NAME)}.`,
    `- Types are checked: both sides of ${code('??')} must be of one type, and so must the two branches of ${code('? :')}; a condition, ${code('and')}, ${code('or')} and ${code('not')} take booleans; ${code('+')} never turns a number into text (write it as text with ${code('fixed')}, ${code('thousands')} or ${code('pad')}). ${code("{combo ?? 'none'}")} is refused with ${code('uses "??" on number and text')}; write ${code("{fixed(combo, 0) ?? 'none'}")}.`,
    `- A card’s ${code('.text')} value is already written with its unit and signs (${code('play.pp.text')} is ${code(sceneText(SAMPLE_SCENE_DATA, 'play.pp') ?? '')}, ${code('play.accuracy.text')} ${code(sceneText(SAMPLE_SCENE_DATA, 'play.accuracy') ?? '')}): do not add one. Some other ${code('.text')} values have none: the accuracy of a play in an element (${code('accuracy.text')}) and of a leaderboard row (${code('item.accuracy.text')}) have no ${code('%')}, ${code('stars.text')} no star and ${code('item.rank.text')} no ${code('#')}. ${code(VALUES_FILE_NAME)} gives an example of each.`,
    `- A results card shows the result of the play, or counts on with the replay when its clip’s Source is Replay: ${code('play.*')} is then the play at that moment, and may change from frame to frame, also while a figure counts up on entering. Nothing has to be written for it. ${code('scene.finalTag')} (${code('formatVersion')} 5 or later) is true when the card is to say that it shows the final result: draw a small “Final result” with ${code('visible')}, and the inspector offers its switch.`,
    '',
    '## Animations',
    '',
    `A node moves with ${code('animations')}: a list of ${code('{ keyframes, on, duration, delay, easing, iterations }')} (or ${code('while')} in place of ${code('on')}). ${code('keyframes')} names an entry of the style’s ${code('keyframes')}, whose steps (${code('"0%"')} to ${code('"100%"')}) may set ${code('x')}, ${code('y')}, ${code('width')}, ${code('height')}, ${code('rotate')}, ${code('scale')}, ${code('translate')}, ${code('opacity')}, ${code('radius')}, ${code('fill')}, ${code('stroke')}, ${code('tint')}, ${code('size')}, ${code('letterSpacing')}, ${code('colour')}, ${code('trimStart')} and ${code('trimEnd')}. ${code('on')} names the event that starts it (${code('combo.break')}, ${code('scene.enter')}…; see Events in ${code(VALUES_FILE_NAME)}) and it runs from the event’s latest happening; ${code('while')} is a condition, and the animation loops while it is true. ${code('duration')} and ${code('delay')} are in ms, ${code('iterations')} a count or ${code("'infinite'")}.`,
    '',
    `Before its ${code('delay')} has passed, and after its last iteration, a node is drawn as it is written, not as at ${code('0%')} or ${code('100%')}. So write a node as it looks once it has come in, and to keep it hidden until then, leave out ${code('delay')} and repeat the first step up to the delay’s share of the duration (${code('"0%"')} and ${code('"30%"')} both ${code('opacity: 0')}, then ${code('"100%"')} at ${code('opacity: 1')}).`,
    '',
    '## Option names the application reads',
    '',
    `The application itself reads these keys of ${code('params')} from any style (an element, a card or the thumbnail): ${boardKeys}. They decide which scores the website is asked for and how they are ranked; a style without them gets the board ranked by ${code(DEFAULT_LEADERBOARD_ORDER)}, the first ${DEFAULT_LEADERBOARD_SIZE} scores, with no mods filter, from the website. Copy them from a built-in leaderboard to let a person change them (the studio shows its leaderboard settings for a style that has the first ${BOARD_DATA_KEYS.length}), and do not use these names for anything else.`,
    '',
  ];
}

/** What kind of folder the page is for. */
export type GuideKind = 'style' | 'look';

/** The text of `GUIDE.md`. */
export function guideText(kind: GuideKind): string {
  checkExamples();
  const folder = kind === 'look' ? 'look folder' : 'style folder';
  const target = '<this folder>';
  const lines: string[] = [
    `# How to work on this ${folder}`,
    '',
    kind === 'look'
      ? `This folder is a whole look: ${code(LAYOUT_FILE_NAME)} (the colours and fonts the styles share, and where each element sits) and one folder for every style the look draws itself.`
      : 'This folder is one style: `style.json` and the pictures and fonts it names. It draws one element, one card or the thumbnail.',
    'A style is plain data: it names shapes, texts and pictures, and the values it reads (the score, the combo, the player’s name…). It runs no program.',
    '',
    '## The loop: change, check, draw, pack',
    '',
    `To begin a new folder (this one was made by it): ${code(`${GUIDE_COMMAND} --style-new <new folder> --from <look or style>`)}. It starts from a built-in look (${builtinLookNamesForText().map(code).join(', ')}) or from one built-in style (such as ${code('builtin:combo.arc')}), which is the nearest thing to an empty folder there is: delete what you do not want and change the rest.`,
    '',
    kind === 'look'
      ? `1. Change the files. A look made from a built-in look is named after it with ${code('(copy)')} and has no description: give it a ${code('name')} and a ${code('description')} of your own in ${code(LAYOUT_FILE_NAME)}. The check and the pack warn (and still pass) while the name is a built-in look’s, under which the installed preset would be listed.`
      : `1. Change the files. A style made from a built-in or an installed style is named after it with ${code('(copy)')}: give it a ${code('name')} of your own in ${code('style.json')}.`,
    `2. Check them: ${code(`${GUIDE_COMMAND} --style-check ${target}`)}. It does what installing does and lists every problem with the file it is in, and the place in the file. Exit code 0: nothing is wrong. 1: problems were listed. 2: the command was wrong (no such folder…). Add ${code('--json')} for the same as data.`,
    `3. Look at the result: ${code(`${GUIDE_COMMAND} --style-preview ${target} --out <pictures folder>`)}. It draws PNG files from made-up data with the program’s own drawing code: the whole picture${kind === 'look' ? ' of the look' : ''}, and each style by itself in a few states (the start, an ordinary moment, a combo break, no data, very long names and wide numbers), and prints the files it wrote. ${code('--only combo')} draws one type (and ${code('whole.png')}). It also lists texts that overlap, or reach out of their plate or box by a pixel or more; a text that shrinks to fit is listed only when it is drawn below 0.55 of its size and below its own ${code('minShrink')}; a row that slides in is not listed. The folder after ${code('--out')} must be new, empty, or made by an earlier run (every picture of the last run is replaced, also those of the types ${code('--only')} left out; nothing else is touched); without ${code('--out')} it is ${code('<this folder>-preview')} beside this folder. Open the pictures and look at them; what each state is made of is under “The made-up data of the previews” below.${kind === 'look' ? ` A folder fresh from ${code('--style-new')} is not always silent: the built-in player card of some looks shrinks the very long name of ${code('long-names')} below the floor (${code('squashed: name …')}); that is the built-in style’s own look.` : ''}`,
    '4. Go back to 1 until the check is silent and the pictures are right.',
    `5. Pack it: ${code(`${GUIDE_COMMAND} --style-pack ${target}`)}. It checks the folder again and, when it is sound, writes ${kind === 'look' ? `a ${code('.ordlayout')} file` : `a ${code('.ordstyle')} file`} beside the folder (${code('--out <file>')} says where). Do not zip the folder yourself: the installer refuses a ${code('GUIDE.md')}, ${code('VALUES.md')} or ${code('schema/')} in it, and folder entries. A file this command did not make is never written over; a file it made is replaced.`,
    kind === 'look'
      ? `6. Install it: in the application, open the Layouts tab and choose ${code('Import layout preset…')}, then pick the ${code('.ordlayout')} file.`
      : `6. Install it: in the studio select an element (or card) of the style’s type, choose ${code('+')} next to ${code('Style')} and pick the ${code('.ordstyle')} file.`,
    '',
    `Each line ${code('--style-preview')} prints about a text reads ${code('style, state: rule: text: what was measured')}: the style and the state it was drawn in, the rule the text breaks, then the text by its id (or two texts, ${code('a and b')}) and the sizes that break the rule:`,
    '',
    table(
      ['Rule', 'What it means'],
      [
        [code('same-row'), 'Two texts on one line overlap.'],
        [code('stacked'), 'Two texts one above the other overlap.'],
        [code('outside-pack'), 'A text reaches out of the style’s box.'],
        [code('clipped'), 'A text reaches out of a group with `clip` that holds it.'],
        [
          code('outside-backing'),
          'A text drawn on a rectangle (a plate, a panel) reaches out of it; a text’s own plate counts too.',
        ],
        [
          code('squashed'),
          'A text is shrunk to fit its `maxWidth` below 0.55 of its width, and below its own `minShrink`.',
        ],
      ],
    ),
    '',
    'An overlap that is meant (a letter printed over a copy of itself) is listed too, and nothing in a style marks it as meant: look at the picture. Only texts are judged: a frame or a shape that stays where it is while the text it should hold grows is seen in the picture alone. The pictures a play downloads (the beatmap’s background, the player’s avatar and the like) are not drawn in the previews: a node that shows one is empty there.',
    '',
    'The commands work while the application is open, and touch nothing of the application: not its library, not its settings, not this folder (only `--style-pack` and `--style-preview` write, and only the file or the folder they are told to).',
    '',
    '## Running the commands',
    '',
    `Every command above is the program with a flag, written ${code(GUIDE_COMMAND)} here.`,
    '',
    `- **Windows:** the program is ${code('osu-replay-director.exe')} in the folder the application is installed in (right-click its shortcut and choose “Open file location”). It is a window program: started from ${code('cmd')} or PowerShell it returns at once and prints nothing. To read what it says, send the output somewhere: ${code('osu-replay-director.exe --style-check <folder> | more')} or ${code('osu-replay-director.exe --style-check <folder> > result.txt')}. To get the exit code, wait for it: ${code('start /wait "" osu-replay-director.exe --style-check <folder>')} then ${code('echo %ERRORLEVEL%')} (in PowerShell: ${code('(Start-Process -Wait -PassThru -NoNewWindow osu-replay-director.exe --style-check,<folder>).ExitCode')}).`,
    `- **Linux:** the program is the ${code('osu-replay-director')} executable of the unpacked download (or the AppImage). ${code('--style-new')}, ${code('--style-check')} and ${code('--style-pack')} draw nothing, so on a machine without a display (a server, a container) start the program with ${code('--ozone-platform=headless')} as its first argument: ${code('osu-replay-director --ozone-platform=headless --style-check <folder>')}. ${code('--style-preview')} draws, so it needs a display: on a machine without one run ${code('xvfb-run -a osu-replay-director --style-preview <folder>')}. Without a display and without the switch the commands say what to do and end with 2. Lines of Chromium and Electron such as ${code('ANGLE Display::initialize error')}, ${code('Failed to connect to the bus')} or ${code('The NODE_OPTION … is not supported in Electron')} are harmless: the program’s own output is the last lines (add ${code('2>/dev/null')} to hide them, or ${code('--json')} to read the result as data).`,
    `- A path with spaces goes in quotes. ${code('<folder>')} is the folder you are working in: the one this page is in.`,
    '',
    '## What is in this folder',
    '',
    table(
      ['File', 'What it is'],
      [
        ...(kind === 'look'
          ? [
              [
                code(LAYOUT_FILE_NAME),
                'The look: the shared theme, and for each element, card and the thumbnail its style, its options and where it sits.',
              ],
              [
                code('styles/<element>/style.json'),
                'The style of an element (one folder for each element type the look draws itself).',
              ],
              [
                code('cards/<card>/style.json'),
                `The style of a card (${SCENE_KINDS.map(code).join(', ')}).`,
              ],
              [code('thumbnail/style.json'), 'The style of the thumbnail picture.'],
            ]
          : [[code('style.json'), 'The style.']]),
        [
          code('images/*.png'),
          'Pictures the style draws (also `.webp`, `.jpg`). Names are lower case letters, digits and dashes.',
        ],
        [code('fonts/*.woff2'), 'Fonts the style draws with (also `.ttf`, `.otf`).'],
        [code('LICENSE.txt'), 'Optional: the licence of what you made.'],
        [code('preview.png'), 'Optional: a picture for the list of styles, at most 640 × 360.'],
        [code(GUIDE_FILE_NAME), 'This page.'],
        [code(VALUES_FILE_NAME), 'Every value, event, function and limit a style may use.'],
        [
          code(`${SCHEMA_FOLDER_NAME}/`),
          `JSON Schemas of ${code('style.json')}${kind === 'look' ? ` and ${code(LAYOUT_FILE_NAME)}` : ''}: the shape only. The check is the verdict.`,
        ],
      ],
    ),
    '',
    `${code('$schema')} is the path of the schema from the file it is in${kind === 'look' ? ` (${code('../../schema/style.schema.json')} in ${code('styles/<element>/')} and ${code('cards/<card>/')}, ${code('../schema/style.schema.json')} in ${code('thumbnail/')})` : ''}, so that an editor checks the file as you type; the check does not read it, and an older path is not a problem.`,
    '',
    'Nothing else may be in a style’s folder: a file with another name, a link, or a folder inside a folder is refused. Files and folders whose names start with a dot (`.git`, `.gitignore`) are left out, so the folder may be kept under version control. Files of this page, the values and the schemas are not part of any style.',
    '',
    '## A style, in short',
    '',
    'This is the smallest style that passes the check. It draws the score as one text:',
    '',
    '```json',
    JSON.stringify(minimalStyle(), null, 2),
    '```',
    '',
    'A style with a picture and options (the picture is `images/badge.png`, listed in `assets` and drawn by an `image` node; the options are in `params` and read as `var(--key)`):',
    '',
    '```json',
    JSON.stringify(styleWithParts(), null, 2),
    '```',
    '',
    `A card (${SCENE_KINDS.map(code).join(', ')}) is the whole frame: its ${code('box')} is 1920 × 1080 with ${code('scale')} at ${code('place')} 0, 0, and it needs ${code('scene')} (${code('natural')}, its length in ms, and optionally ${code('settle')}, ${code('in')}, ${code('out')} and ${code('background')}). It reads the scene’s values in ${code(VALUES_FILE_NAME)} (Scenes) and of a play’s values only ${[...SCENE_GENERAL_VALUES].map(code).join(', ')}. With ${code('"plays": 2')} (${code('formatVersion')} 6 or later) it is a card for videos of two plays: it reads the beatmap as above and each play by its side, ${code('left.')} or ${code('right.')} before a name (${code('left.player.name')}, ${code('right.play.accuracy.text')}), and a person chooses which play is on the left. Only projects of two plays list it, and they list no card without it. The smallest results card, with a variable and an animation:`,
    '',
    '```json',
    JSON.stringify(minimalCard(), null, 2),
    '```',
    '',
    `- ${code('id')} is ${code('namespace:type.name')}; ${code('type')} is the element (${code('score')}, ${code('combo')}…), a card or ${code('thumbnail')}; ${code('character')} needs ${code('formatVersion')} 6 or later.`,
    `- ${code('box')} is the size the style is drawn in, in a frame of 1920 × 1080; ${code('resize')} is ${code('scale')} (drawn at that size, then scaled to the element) or ${code('fill')} (laid out again at the element’s real size). When the element’s box has other proportions than the style’s, a style that scales is stretched to fill it for ${sizingOf('free')}, and kept in proportion, at the smaller of the two scales and centred, for ${sizingOf('uniform')}.`,
    `- ${code('orientation')} (${code('formatVersion')} 5 or later) is ${code('"vertical"')} for a style made for vertical videos (9:16): the frame is then 1080 × 1920, so ${code('place')} is a place in that frame and a card’s ${code('box')} is 1080 × 1920. Leave it out for a style made for horizontal videos. A horizontal project does not list the vertical ones. A vertical project lists a horizontal one only when the application has no vertical drawing of its kind (health and text, for example) and no vertical style stands for it. A clip that has a style of the other shape keeps it, at its size and at the same share of the frame. A vertical style whose id is another’s followed by ${code('-vertical')} (${code('mine:text.simple')} and ${code('mine:text.simple-vertical')}) stands for it: a vertical project lists it instead of that one. When a vertical version is made, the texts and pictures you added change to it, unless its ${code('place')} is over the picture in the middle of the frame (y 656 to 1264). The cards and the other elements are those of the vertical layout preset.`,
    `- ${code('root')} lists the nodes, drawn in order, the last on top: ${code('group')}, ${code('rect')}, ${code('ellipse')}, ${code('polygon')}, ${code('image')}, ${code('text')} and ${code('repeat')}. A value written in braces (${code('{score}')}) is read while the play runs; other properties may be written as an expression over the values too.`,
    `- ${code('params')} are the options a person can change in the application (a colour, a number, a switch, a choice…); a style reads one as ${code('var(--key)')}. ${code('theme.accent')} and the other ${code('theme.*')} names read the theme. ${code('assets')} lists the pictures (one name each, the file under ${code('images/')}, ${code('slice')} for a stretchable frame) and ${code('fonts')} the fonts. The properties of every node and of every option are in ${code(`${SCHEMA_FOLDER_NAME}/style.schema.json`)}; the names a style may read while the play runs are in ${code(VALUES_FILE_NAME)}: search it, do not read it all.`,
    `- ${code('vars')} names expressions the style reads as ${code('var(--name)')}, like an option that nobody can change; ${code('keyframes')} names the steps of animations (see Animations); ${code('follow')} (a leaderboard, ${code('formatVersion')} 2 or later) is a window of rows that scrolls with the play’s row; ${code('scene')} is a card’s timing. Their properties are in ${code(`${SCHEMA_FOLDER_NAME}/style.schema.json`)}.`,
    `- ${code('formatVersion')} (now ${STYLE_PACK_FORMAT_VERSION}) says which version of the format the style is written for; a style that uses something newer than that is refused.`,
    `- Every name a style reads, and every function, is listed in ${code(VALUES_FILE_NAME)}. A name that is not there is refused.`,
    '',
  ];
  if (kind === 'look') {
    lines.push(
      `## ${LAYOUT_FILE_NAME}`,
      '',
      `${code('theme')} is the theme the styles share: the accent and the colours, the three fonts, the plates, the letter spacing. Every element reads it through ${code('theme.*')}, so changing ${code('theme.accent')} changes every style that follows the accent.`,
      '',
      `The frame of a look is ${frameSize('horizontal')}. With ${code('"shape": "vertical"')} the look is for vertical videos (9:16), and its frame is ${frameSize('vertical')}: every ${code('box')} below is then a place in that frame. A look can be put only in a project of its own shape, and a project that follows the folder takes nothing of a version saved for the other one. Two more keys are for vertical looks only: ${code('playfield')}, the box of the osu! playfield, 4:3 give or take a pixel (left out: its usual place; a project that follows the folder moves its play with it, unless the person moved it), and an element’s ${code('scale')}.`,
      '',
      `${code('elements')}, ${code('cards')} and ${code('thumbnail')} say what each place draws. An entry has:`,
      '',
      table(
        ['Key', 'Meaning'],
        [
          [
            code('style'),
            `${code('"folder"')} (the default): the style in this entry’s folder. Or the id of a built-in style (${code('"builtin:combo.arc"')}), when you do not make one for it.`,
          ],
          [
            code('options'),
            'Values of the style’s options. Only what differs from the style’s defaults needs to be written, with one exception: a built-in Facet style is flat unless `"gemFacets": true` is written.',
          ],
          [
            code('theme'),
            'What this entry changes of the shared theme, and nothing else (`{ "accent": "#ff8800" }`).',
          ],
          [
            code('box'),
            `Elements only: where it sits, ${code('{ "x", "y", "width", "height" }')} in the frame (${frameSize('horizontal')}, or ${frameSize('vertical')} in a vertical look). Left out: the style’s own place. A folder made from a look writes one for every element: when you change the size of a style’s ${code('box')}, change this one too, or take it out. A style with ${code('resize: scale')} is scaled to this box as “A style, in short” says (stretched for some types, kept in proportion for others); one with ${code('resize: fill')} is laid out at this box’s own size.`,
          ],
          [
            code('scale'),
            `Elements of a vertical look only: how big the element is drawn, about the middle of its box (${code('0.5625')} is 56%). Left out: 1.`,
          ],
          [
            code('track'),
            `Elements only: the name of the track the element’s clip has in the studio’s time line (a track is one row of the time line, and each element sits on its own). Letters, digits and dashes, starting with a letter, at most 30 characters (its clip is named after it, with ${code('-1')} added). No two elements may have the same, and none may be named like the clip of another (${code('combo-1')} beside an element on ${code('combo')}). An element on a track that a look makes itself (${MADE_TRACKS}), or on a folder of tracks (${MADE_FOLDERS}) when the look makes that folder, is warned of and put on a track of its own. Left out, it is the element type in kebab-case (${code('hit-error')} for ${code('hitError')}).`,
          ],
        ],
      ),
      '',
      `An element is drawn only when it has an entry. Where each one is when it has no ${code('box')}, and where the Arc look puts it:`,
      '',
      table(['Element', 'Its own place: x, y, size', 'In the Arc look: x, y, size'], boxRows()),
      '',
      'A look keeps one style for each element type and each card, and the thumbnail’s style, options and theme. What a layout preset holds beyond that (extra tracks, timing and keyframes of clips, the thumbnail’s layers, the settings of the video) has no place in this folder; when a folder is made from a layout preset, the command lists what could not be held.',
      '',
    );
  }
  lines.push(
    ...expressionLines(),
    ...placingLines(),
    ...recipeLines(kind, (recipe) => JSON.stringify(recipe.parts, null, 2)),
    ...previewDataLines(),
    '## The mistakes made most',
    '',
    'Each row is a real answer of the check to that mistake.',
    '',
    table(
      ['Mistake', 'What the check says', 'What to do'],
      mistakeRows().map((row) => [row.what, code(row.says), row.fix]),
    ),
    '',
    '## Limits',
    '',
    `A style beyond one of these limits is refused whole, never cut. The rest are in ${code(VALUES_FILE_NAME)}, where a frame beyond ${code('frameNodes')}, ${code('framePoints')} or ${code('frameWork')} is not drawn instead.`,
    '',
    table(['Limit', 'Value', 'What it limits'], limitRows()),
    '',
    '## When it is done',
    '',
    'The check is the one installing makes: a style it passes is one the application installs, and one it refuses is one the application refuses, with the same words. Pack it (step 5 of the loop) and install the file.',
    '',
  );
  return lines.join('\n');
}

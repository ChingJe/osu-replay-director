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

import { copyData } from '../field-checks.ts';
import { STYLE_PACK_LIMIT_INFO } from '../styles/style-pack-limits.ts';
import { validateStylePack } from '../style-packs/validate.ts';
import { BUILTIN_PACKS } from '../style-packs/builtin/index.ts';
import { LAYOUT_BOXES } from '../style-packs/builtin/sets/geometry.ts';
import type { SetElementType } from '../style-packs/builtin/sets/geometry.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../style-packs/types.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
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

/** Throws when an example of the page is not one the check accepts. */
function checkExamples(): void {
  const examples: [Json, string[]][] = [
    [minimalStyle(), ['style.json']],
    [styleWithParts(), ['style.json', 'images/badge.png']],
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
    what: 'The version is not three numbers (`1`)',
    make: (style) => {
      style.version = '1';
    },
    fix: 'Write it as `1.0.0`.',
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

function table(head: string[], rows: string[][]): string {
  const line = (cells: string[]): string => `| ${cells.join(' | ')} |`;
  return [line(head), line(head.map(() => '---')), ...rows.map(line)].join('\n');
}

/** The size limits a person meets, from the tables the check reads. */
const LIMITS: readonly (keyof typeof STYLE_PACK_LIMIT_INFO)[] = [
  'entries',
  'jsonBytes',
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
    `To begin a new folder (this one was made by it): ${code(`${GUIDE_COMMAND} --style-new <new folder> --from <look or style>`)}. It starts from a built-in look (${code('arc')}, ${code('block')}, ${code('hairline')}, ${code('arcade')}, ${code('stable-plus')}, ${code('showcase')}, ${code('no-hud')}) or from one built-in style (such as ${code('builtin:combo.arc')}), which is the nearest thing to an empty folder there is: delete what you do not want and change the rest.`,
    '',
    '1. Change the files.',
    `2. Check them: ${code(`${GUIDE_COMMAND} --style-check ${target}`)}. It does what installing does and lists every problem with the file it is in, and the place in the file. Exit code 0: nothing is wrong. 1: problems were listed. 2: the command was wrong (no such folder…). Add ${code('--json')} for the same as data.`,
    `3. Look at the result: ${code(`${GUIDE_COMMAND} --style-preview ${target} --out <pictures folder>`)}. It draws PNG files from made-up data with the program’s own drawing code: the whole picture${kind === 'look' ? ' of the look' : ''}, and each style by itself in a few states (the start, an ordinary moment, a combo break, no data, very long names and wide numbers), and prints the files it wrote. ${code('--only combo')} draws one type. It also lists texts that overlap, or reach out of their plate or box by a pixel or more; a text that shrinks to fit is listed only when it is drawn below 0.55 of its size and below its own ${code('minShrink')}; a row that slides in is not listed. The folder after ${code('--out')} must be new, empty, or made by an earlier run (the pictures of the last run are replaced, nothing else is touched); without ${code('--out')} it is ${code('<this folder>-preview')} beside this folder. Open the pictures and look at them.`,
    '4. Go back to 1 until the check is silent and the pictures are right.',
    `5. Pack it: ${code(`${GUIDE_COMMAND} --style-pack ${target}`)}. It checks the folder again and, when it is sound, writes ${kind === 'look' ? `a ${code('.ordlayout')} file` : `a ${code('.ordstyle')} file`} beside the folder (${code('--out <file>')} says where). Do not zip the folder yourself: the installer refuses a ${code('GUIDE.md')}, ${code('VALUES.md')} or ${code('schema/')} in it, and folder entries. A file this command did not make is never written over; a file it made is replaced.`,
    kind === 'look'
      ? `6. Install it: in the application, open the Layouts tab and choose ${code('Import layout preset…')}, then pick the ${code('.ordlayout')} file.`
      : `6. Install it: in the studio select an element (or card) of the style’s type, choose ${code('+')} next to ${code('Style')} and pick the ${code('.ordstyle')} file.`,
    '',
    'The commands work while the application is open, and touch nothing of the application: not its library, not its settings, not this folder (only `--style-pack` and `--style-preview` write, and only the file or the folder they are told to).',
    '',
    '## Running the commands',
    '',
    `Every command above is the program with a flag, written ${code(GUIDE_COMMAND)} here.`,
    '',
    `- **Windows:** the program is ${code('osu-replay-director.exe')} in the folder the application is installed in (right-click its shortcut and choose “Open file location”). It is a window program: started from ${code('cmd')} or PowerShell it returns at once and prints nothing. To read what it says, send the output somewhere: ${code('osu-replay-director.exe --style-check <folder> | more')} or ${code('osu-replay-director.exe --style-check <folder> > result.txt')}. To get the exit code, wait for it: ${code('start /wait "" osu-replay-director.exe --style-check <folder>')} then ${code('echo %ERRORLEVEL%')} (in PowerShell: ${code('(Start-Process -Wait -PassThru -NoNewWindow osu-replay-director.exe --style-check,<folder>).ExitCode')}).`,
    `- **Linux:** the program is the ${code('osu-replay-director')} executable of the unpacked download (or the AppImage). ${code('--style-new')}, ${code('--style-check')} and ${code('--style-pack')} draw nothing, so on a machine without a display (a server, a container) start the program with ${code('--ozone-platform=headless')} as its first argument: ${code('osu-replay-director --ozone-platform=headless --style-check <folder>')}. ${code('--style-preview')} draws, so it needs a display: on a machine without one run ${code('xvfb-run -a osu-replay-director --style-preview <folder>')}. Without a display and without the switch the commands say what to do and end with 2.`,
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
    `- ${code('id')} is ${code('namespace:type.name')}; ${code('type')} is the element (${code('score')}, ${code('combo')}…), a card or ${code('thumbnail')}.`,
    `- ${code('box')} is the size the style is drawn in, in a frame of 1920 × 1080; ${code('resize')} is ${code('scale')} (drawn at that size, then scaled to the element) or ${code('fill')} (laid out again at the element’s real size).`,
    `- ${code('root')} lists the nodes, drawn in order, the last on top: ${code('group')}, ${code('rect')}, ${code('ellipse')}, ${code('polygon')}, ${code('image')}, ${code('text')} and ${code('repeat')}. A value written in braces (${code('{score}')}) is read while the play runs; other properties may be written as an expression over the values too.`,
    `- ${code('params')} are the options a person can change in the application (a colour, a number, a switch, a choice…); a style reads one as ${code('var(--key)')}. ${code('theme.accent')} and the other ${code('theme.*')} names read the theme. ${code('assets')} lists the pictures (one name each, the file under ${code('images/')}, ${code('slice')} for a stretchable frame) and ${code('fonts')} the fonts. The properties of every node and of every option are in ${code(`${SCHEMA_FOLDER_NAME}/style.schema.json`)}; the names a style may read while the play runs are in ${code(VALUES_FILE_NAME)}: search it, do not read it all.`,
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
            'Values of the style’s options. Only what differs from the style’s defaults needs to be written.',
          ],
          [
            code('theme'),
            'What this entry changes of the shared theme, and nothing else (`{ "accent": "#ff8800" }`).',
          ],
          [
            code('box'),
            'Elements only: where it sits, `{ "x", "y", "width", "height" }` in the 1920 × 1080 frame. Left out: the style’s own place.',
          ],
          [
            code('track'),
            'Elements only: the name of the track the element’s clip has in the studio’s time line (a track is one row of the time line, and each element sits on its own). Letters, digits and dashes, starting with a letter, at most 64 characters, and no two elements may have the same. Left out, it is the element type in kebab-case (`hit-error` for `hitError`).',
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
    `A style beyond a limit is refused whole, never cut. The rest are in ${code(VALUES_FILE_NAME)}.`,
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

/**
 * `layout.json`, the file that makes a folder a whole look: the theme the styles share, and for
 * every element, card and the thumbnail which style it uses (the folder's own, or a built-in
 * one), where the element sits and the style's options. It holds what a layout preset's `tracks`,
 * `scenes` and `thumb` parts hold of a look, written so that a person can read and change it.
 *
 * The file is data from outside: it is read as strictly as a layout preset (exactly the keys
 * listed, each of the right kind and in range), and every wrong place is reported, not only the
 * first.
 */

import {
  Invalid,
  copyData,
  isPlainObject,
  number,
  object,
  pattern,
  text,
} from '../field-checks.ts';
import { isLaterVersion } from '../newer-version.ts';
import { TRANSFORM_LIMITS } from '../edit/limits.ts';
import { drawnPlayfieldBox } from '../edit/playfield-box.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { checkOptionShape } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { LAYOUT_RECT_LIMITS } from '../styles/reference-frame.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import { THUMBNAIL_TYPE } from '../styles/element-types.ts';
import { checkComponentTheme } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { STORED_SHAPE } from '../layout-presets/layout-preset.ts';
import { withoutUnchosenSource } from '../stored-looks/added-options.ts';
import { LOOK_ELEMENT_TYPES } from './names.ts';
import type { LookElementType } from './names.ts';

export const STYLE_FOLDER_FORMAT = 'osu-replay-director/style-folder';
/** The version of `layout.json`. Any other version is refused. */
export const STYLE_FOLDER_FORMAT_VERSION = 1;

/** `style` of an entry that uses the style folder holds for it. */
export const FOLDER_STYLE = 'folder';

/** Longest name, author and description, characters (those of a layout preset). */
export const LAYOUT_FILE_LIMITS = Object.freeze({ name: 80, author: 80, description: 2000 });

/** A theme with only the fields an entry changes; every field of a theme may be left out. */
export type ThemeOverride = { [K in string]?: unknown };

/** What an element, a card or the thumbnail uses. */
export interface FolderStyleChoice {
  /**
   * `"folder"` (the default): the style in the folder of this entry. Otherwise the id of a
   * built-in style (`builtin:combo.arc`).
   */
  style?: string;
  /** Option values over the style's defaults. */
  options?: OptionValues;
  /** What of the shared `theme` this entry changes. */
  theme?: ThemeOverride;
}

/**
 * An element: where it sits in the reference frame (1920 by 1080, or 1080 by 1920 in a vertical
 * layout), besides what it uses.
 */
export interface FolderElement extends FolderStyleChoice {
  /** Its box; absent or null: the style's own place. */
  box?: LayoutRect | null;
  /** Only in a vertical layout: how big it is drawn, about the middle of its box; absent: 1. */
  scale?: number;
  /**
   * The id of the element's track, which is how a layout preset's tracks are matched with a
   * project's; the element type in kebab-case (`hit-error`) when left out.
   */
  track?: string;
}

export interface LayoutFile {
  format: typeof STYLE_FOLDER_FORMAT;
  formatVersion: typeof STYLE_FOLDER_FORMAT_VERSION;
  $schema?: string;
  name: string;
  author: string;
  description: string;
  /** Left out for a horizontal video. */
  shape?: 'vertical';
  /** Only in a vertical layout: the play and its background are a horizontal picture in the middle. */
  horizontalPicture?: true;
  /** Only in a vertical layout without a horizontal picture: where the osu! playfield is, 4:3; absent: its usual place. */
  playfield?: LayoutRect;
  /** The theme the styles share (the colours, fonts and plates their `theme.*` values read). */
  theme: ComponentTheme;
  elements: Partial<Record<LookElementType, FolderElement>>;
  cards: Partial<Record<SceneKind, FolderStyleChoice>>;
  thumbnail?: FolderStyleChoice;
}

/** How far the height of a `playfield` may be from 4:3, px: a person writes whole numbers. */
const PLAYFIELD_ROUNDING = 1;

/** One thing wrong in a file: where in it, and what. */
export interface FileProblem {
  /** The JSON path in the file (`elements.combo.box.width`), or `(file)`. */
  path: string;
  message: string;
}

/** `Invalid`'s text (`elements.combo.box must be an object`) as a place and a message. */
function problemOf(error: Invalid): FileProblem {
  const at = error.message.indexOf(' must be ');
  if (at === -1) return { path: '(file)', message: error.message };
  return { path: error.message.slice(0, at), message: error.message.slice(at + 1) };
}

/** Runs `check`, adding its problem (if any) to `problems`. */
function collect(problems: FileProblem[], check: () => void): void {
  try {
    check();
  } catch (error) {
    if (!(error instanceof Invalid)) throw error;
    problems.push(problemOf(error));
  }
}

function checkBox(value: unknown, path: string): void {
  const fields = object(value, path, ['x', 'y', 'width', 'height']);
  const { position, size } = LAYOUT_RECT_LIMITS;
  number(fields.x, `${path}.x`, position.min, position.max);
  number(fields.y, `${path}.y`, position.min, position.max);
  number(fields.width, `${path}.width`, size.min, size.max);
  number(fields.height, `${path}.height`, size.min, size.max);
}

/** The shape of a theme override: an object of objects ending in numbers, texts and switches. */
function checkOverride(value: unknown, path: string, depth = 0): void {
  if (!isPlainObject(value)) throw new Invalid(`${path} must be an object`);
  if (depth > 3) throw new Invalid(`${path} must be nested at most 3 levels`);
  for (const [key, entry] of Object.entries(value)) {
    if (isPlainObject(entry)) checkOverride(entry, `${path}.${key}`, depth + 1);
    else if (!['string', 'number', 'boolean'].includes(typeof entry)) {
      throw new Invalid(`${path}.${key} must be a text, a number or a switch`);
    }
  }
}

function checkChoice(
  value: unknown,
  path: string,
  extra: readonly string[],
  problems: FileProblem[],
): void {
  if (!isPlainObject(value)) {
    problems.push({ path, message: 'must be an object' });
    return;
  }
  const fields = value;
  const known = ['style', 'options', 'theme', ...extra];
  for (const key of unknownKeys(fields, known)) {
    problems.push({
      path: `${path}.${key}`,
      message: `is not a field here (the fields are ${known.join(', ')})`,
    });
  }
  if (fields.style !== undefined) {
    collect(problems, () => {
      if (fields.style !== FOLDER_STYLE) {
        pattern(
          fields.style,
          `${path}.style`,
          /^builtin:[a-zA-Z]+\.[a-z0-9-]+$/,
          `"${FOLDER_STYLE}" or the id of a built-in style (builtin:combo.arc)`,
        );
      }
    });
  }
  if (fields.options !== undefined)
    collect(problems, () => checkOptionShape(fields.options, `${path}.options`));
  if (fields.theme !== undefined)
    collect(problems, () => checkOverride(fields.theme, `${path}.theme`));
  if (extra.includes('box') && fields.box !== undefined && fields.box !== null) {
    collect(problems, () => checkBox(fields.box, `${path}.box`));
  }
  if (extra.includes('scale') && fields.scale !== undefined) {
    const { min, max } = TRANSFORM_LIMITS.scale;
    collect(problems, () => number(fields.scale, `${path}.scale`, min, max));
  }
  if (extra.includes('track') && fields.track !== undefined) {
    collect(problems, () =>
      pattern(
        fields.track,
        `${path}.track`,
        /^[a-z][a-z0-9-]{0,63}$/,
        'a track id (letters, digits and dashes)',
      ),
    );
  }
}

/** The keys of an object that are not in `known`, for a message. */
function unknownKeys(value: Record<string, unknown>, known: readonly string[]): string[] {
  return Object.keys(value).filter((key) => !known.includes(key));
}

/**
 * Reads `layout.json` (the parsed value). The problems are every wrong place found; the layout is
 * given only when there is none. Whether the styles it names exist in the folder, and whether its
 * options suit them, is checked with the styles (`checkFolderLayout`).
 */
export function readLayoutFile(
  json: unknown,
): { layout: LayoutFile; problems: [] } | { layout: null; problems: FileProblem[] } {
  const problems: FileProblem[] = [];
  if (!isPlainObject(json)) {
    return { layout: null, problems: [{ path: '(file)', message: 'must be a JSON object' }] };
  }
  collect(problems, () => {
    if (json.format !== STYLE_FOLDER_FORMAT) {
      throw new Invalid(`format must be "${STYLE_FOLDER_FORMAT}"`);
    }
  });
  if (problems.length === 0 && isLaterVersion(json.formatVersion, STYLE_FOLDER_FORMAT_VERSION)) {
    return {
      layout: null,
      problems: [
        {
          path: 'formatVersion',
          message: 'This layout needs a newer version of osu-replay-director',
        },
      ],
    };
  }
  collect(problems, () => {
    if (json.formatVersion !== STYLE_FOLDER_FORMAT_VERSION) {
      throw new Invalid(`formatVersion must be ${STYLE_FOLDER_FORMAT_VERSION}`);
    }
  });
  collect(problems, () => text(json.name, 'name', LAYOUT_FILE_LIMITS.name));
  collect(problems, () => {
    if (json.author !== '') text(json.author, 'author', LAYOUT_FILE_LIMITS.author);
  });
  collect(problems, () => {
    if (json.description !== '')
      text(json.description, 'description', LAYOUT_FILE_LIMITS.description);
  });
  collect(problems, () => {
    if (json.$schema !== undefined) text(json.$schema, '$schema', 200);
  });
  collect(problems, () => {
    if (Object.hasOwn(json, 'shape') && json.shape !== 'vertical') {
      throw new Invalid(`shape must be ${STORED_SHAPE}`);
    }
  });
  collect(problems, () => {
    if (!Object.hasOwn(json, 'horizontalPicture')) return;
    if (json.horizontalPicture !== true || json.shape !== 'vertical') {
      throw new Invalid(
        'horizontalPicture must be true in a layout whose shape is "vertical", or left out',
      );
    }
  });
  collect(problems, () => {
    if (!Object.hasOwn(json, 'playfield')) return;
    if (json.shape !== 'vertical' || Object.hasOwn(json, 'horizontalPicture')) {
      throw new Invalid(
        'playfield must be left out, except in a layout whose shape is "vertical" without horizontalPicture',
      );
    }
    checkBox(json.playfield, 'playfield');
    const { width, height } = json.playfield as LayoutRect;
    const drawn = drawnPlayfieldBox(json.playfield as LayoutRect).height;
    if (Math.abs(height - drawn) > PLAYFIELD_ROUNDING) {
      throw new Invalid(
        `playfield must be 4:3, as the playfield is (a width of ${width} goes with a height of ${drawn})`,
      );
    }
  });
  collect(problems, () => checkComponentTheme(json.theme, 'theme'));
  const known = [
    '$schema',
    'format',
    'formatVersion',
    'name',
    'author',
    'description',
    'shape',
    'horizontalPicture',
    'playfield',
    'theme',
    'elements',
    'cards',
    'thumbnail',
  ];
  for (const key of unknownKeys(json, known)) {
    problems.push({ path: key, message: 'is not a field of layout.json' });
  }
  if (!isPlainObject(json.elements)) {
    problems.push({ path: 'elements', message: 'must be an object' });
  } else {
    const fields = json.shape === 'vertical' ? ['box', 'scale', 'track'] : ['box', 'track'];
    for (const key of Object.keys(json.elements)) {
      if (!(LOOK_ELEMENT_TYPES as readonly string[]).includes(key)) {
        problems.push({
          path: `elements.${key}`,
          message: `is not an element type (${LOOK_ELEMENT_TYPES.join(', ')})`,
        });
      } else {
        checkChoice(json.elements[key], `elements.${key}`, fields, problems);
      }
    }
  }
  if (!isPlainObject(json.cards)) {
    problems.push({ path: 'cards', message: 'must be an object' });
  } else {
    for (const key of Object.keys(json.cards)) {
      if (!(SCENE_KINDS as readonly string[]).includes(key)) {
        problems.push({
          path: `cards.${key}`,
          message: `is not a card (${SCENE_KINDS.join(', ')})`,
        });
      } else {
        checkChoice(json.cards[key], `cards.${key}`, [], problems);
      }
    }
  }
  if (json.thumbnail !== undefined) checkChoice(json.thumbnail, THUMBNAIL_TYPE, [], problems);
  if (problems.length > 0) return { layout: null, problems };
  const layout = copyData(json) as unknown as LayoutFile;
  const board = layout.elements.leaderboard;
  if (board?.options !== undefined) board.options = withoutUnchosenSource(board.options);
  return { layout, problems: [] };
}

/** The frame a look is made for, and whether the play is a horizontal picture in a vertical one. */
export type LookFrame = 'horizontal' | 'vertical' | 'verticalPicture';

/** The frame of the text of a `layout.json`; horizontal for one that cannot be read (a damaged record). */
export function frameOfLayout(text: string): LookFrame {
  try {
    const layout: unknown = JSON.parse(text);
    if (!isPlainObject(layout) || layout.shape !== 'vertical') return 'horizontal';
    return layout.horizontalPicture === true ? 'verticalPicture' : 'vertical';
  } catch {
    return 'horizontal';
  }
}

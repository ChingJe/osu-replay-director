/**
 * The JSON Schemas a folder of styles carries in `schema/`: the one of `style.json` (the public
 * reference, `docs/reference/style-pack.schema.json`, kept here as a generated module) and the one of `layout.json`, which is made
 * here from the same lists the reader of `layout.json` uses. They describe the shape only, for
 * whatever helps with writing the files; the check (`--style-check`) is the verdict.
 */

import { SCENE_KINDS } from '../scene-kinds.ts';
import { EASINGS, FONT_IDS, FONT_ROLES, OUTLINE_GROUPS, PLATES } from '../theme/theme.ts';
import { TRANSFORM_LIMITS } from '../edit/limits.ts';
import { LAYOUT_RECT_LIMITS } from '../styles/reference-frame.ts';
import {
  LAYOUT_FILE_LIMITS,
  STYLE_FOLDER_FORMAT,
  STYLE_FOLDER_FORMAT_VERSION,
} from './layout-file.ts';
import { LOOK_ELEMENT_TYPES } from './names.ts';

/** A number schema's bounds from a `{ min, max }`. */
const range = ({ min, max }: { min: number; max: number }) => ({ minimum: min, maximum: max });

const colour = { type: 'string', pattern: '^#[0-9a-f]{6}$' };
const unit = { type: 'number', minimum: 0, maximum: 1 };

/** The shape of a theme; `partial` leaves every field optional, as an override of the shared one is. */
function themeSchema(partial: boolean): Record<string, unknown> {
  const object = (
    properties: Record<string, unknown>,
    optional: Record<string, unknown> = {},
  ): Record<string, unknown> => ({
    type: 'object',
    additionalProperties: false,
    ...(partial ? {} : { required: Object.keys(properties) }),
    properties: { ...properties, ...optional },
  });
  const outlineWidth = { type: 'number', minimum: 0, maximum: 0.12 };
  const group = {
    type: 'object',
    additionalProperties: false,
    properties: { width: outlineWidth, colour },
  };
  const outlineGroups = {
    type: 'object',
    additionalProperties: false,
    properties: Object.fromEntries(OUTLINE_GROUPS.map((name) => [name, group])),
  };
  return object({
    baseId: { type: 'string', pattern: '^[a-z0-9][a-z0-9-]{0,63}$' },
    accent: colour,
    colours: object({
      text: colour,
      muted: colour,
      surface: colour,
      surfaceAlpha: unit,
      border: colour,
      borderAlpha: unit,
      judgement: object({ great: colour, ok: colour, meh: colour, miss: colour }),
    }),
    fonts: object(Object.fromEntries(FONT_ROLES.map((role) => [role, { enum: [...FONT_IDS] }]))),
    plate: { enum: [...PLATES] },
    card: object({
      radius: { type: 'number', minimum: 0, maximum: 64 },
      plate: { enum: [...PLATES] },
      shadow: unit,
    }),
    text: object(
      {
        shadow: unit,
        letterSpacing: { type: 'number', minimum: -0.1, maximum: 0.5 },
        uppercaseLabels: { type: 'boolean' },
      },
      {
        outline: outlineWidth,
        outlineColour: colour,
        outlineGroups,
        shadowOpacity: unit,
        shadowDistance: { type: 'number', minimum: 0, maximum: 0.25 },
        shadowBlur: { type: 'number', minimum: 0, maximum: 0.4 },
        shadowAngle: { type: 'integer', minimum: 0, maximum: 359 },
        shadowColour: colour,
      },
    ),
    motion: object({
      enterMs: { type: 'number', minimum: 0, maximum: 3000 },
      stagger: { type: 'number', minimum: 0, maximum: 2 },
      easing: { enum: [...EASINGS] },
    }),
  });
}

const choice = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  type: 'object',
  additionalProperties: false,
  properties: {
    style: {
      description:
        '"folder" (the default): the style in the folder of this entry. Otherwise the id of a built-in style, such as builtin:combo.arc.',
      type: 'string',
      pattern: '^(folder|builtin:[a-zA-Z]+\\.[a-z0-9-]+)$',
    },
    options: {
      description: 'Option values over the style defaults.',
      type: 'object',
      additionalProperties: { type: ['string', 'number', 'boolean'] },
    },
    theme: { ...themeSchema(true), description: 'What this entry changes of the shared theme.' },
    ...extra,
  },
});

const BOX = {
  type: 'object',
  additionalProperties: false,
  required: ['x', 'y', 'width', 'height'],
  properties: {
    x: { type: 'number', ...range(LAYOUT_RECT_LIMITS.position) },
    y: { type: 'number', ...range(LAYOUT_RECT_LIMITS.position) },
    width: { type: 'number', ...range(LAYOUT_RECT_LIMITS.size) },
    height: { type: 'number', ...range(LAYOUT_RECT_LIMITS.size) },
  },
};

const LAYOUT_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'osu-replay-director look (layout.json)',
  description:
    'The shape of layout.json. Whether the styles it names exist and suit their options is checked by the program (--style-check).',
  type: 'object',
  additionalProperties: false,
  required: [
    'format',
    'formatVersion',
    'name',
    'author',
    'description',
    'theme',
    'elements',
    'cards',
  ],
  properties: {
    $schema: { type: 'string' },
    format: { const: STYLE_FOLDER_FORMAT },
    formatVersion: { const: STYLE_FOLDER_FORMAT_VERSION },
    name: { type: 'string', minLength: 1, maxLength: LAYOUT_FILE_LIMITS.name },
    author: { type: 'string', maxLength: LAYOUT_FILE_LIMITS.author },
    description: { type: 'string', maxLength: LAYOUT_FILE_LIMITS.description },
    shape: {
      description:
        'For a vertical (9:16) video: the frame is 1080 by 1920. None: a horizontal one.',
      const: 'vertical',
    },
    horizontalPicture: {
      description:
        'Only with shape: the play is a horizontal picture in the middle of the frame, over a blurred background.',
      const: true,
    },
    playfield: {
      description:
        'Only with shape and without horizontalPicture: where the osu! playfield (512 by 384) is in the frame. The box is 4:3, give or take a pixel. None: its usual place.',
      ...BOX,
    },
    theme: { ...themeSchema(false), description: 'The theme the styles share.' },
    elements: {
      description: 'The elements of the look, back to front, by element type.',
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(
        LOOK_ELEMENT_TYPES.map((type) => [
          type,
          choice({
            box: {
              description:
                'Where it sits in the frame (1920 by 1080; 1080 by 1920 with the shape "vertical"); none: the style own place.',
              oneOf: [{ type: 'null' }, BOX],
            },
            scale: {
              description:
                'Only with the shape "vertical": how big it is drawn, about the middle of its box. None: 1.',
              type: 'number',
              ...range(TRANSFORM_LIMITS.scale),
            },
            track: { type: 'string', pattern: '^[a-z][a-z0-9-]{0,63}$' },
          }),
        ]),
      ),
    },
    cards: {
      type: 'object',
      additionalProperties: false,
      properties: Object.fromEntries(SCENE_KINDS.map((kind) => [kind, choice()])),
    },
    thumbnail: choice(),
  },
  dependentRequired: { horizontalPicture: ['shape'], playfield: ['shape'] },
  not: { required: ['horizontalPicture', 'playfield'] },
  anyOf: [
    { required: ['shape'] },
    {
      properties: {
        elements: { additionalProperties: { type: 'object', properties: { scale: false } } },
      },
    },
  ],
};

/** `schema/style.schema.json`. */
export { STYLE_SCHEMA_TEXT } from './style-schema-text.ts';
/** `schema/layout.schema.json`. */
export const LAYOUT_SCHEMA_TEXT = `${JSON.stringify(LAYOUT_SCHEMA, null, 2)}\n`;

/**
 * The shape of a style pack's `style.json` as authors write it. Anything a value can be (a
 * number, a colour, a switch) may also be an expression written as a text (see `expression.ts`);
 * the validator parses those once and checks their types, so these types only describe the
 * JSON. Every object accepts only the keys listed here.
 */

import type { StyledType } from '../styles/element-types.ts';
import type { OptionValue } from '../styles/option-schema.ts';

export const STYLE_PACK_FORMAT = 'osu-replay-director/style';
/** The newest version of the format this program reads; a newer file is refused. */
export const STYLE_PACK_FORMAT_VERSION = 1;

/** A number, or an expression (or `"50%"` of the parent's box for a geometry value). */
export type NumberValue = number | string;
export type BooleanValue = boolean | string;

export interface StyleParamBase {
  key: string;
  label: string;
  /** The inspector's section title; none: the pack's own "options" section. */
  group?: string;
  /** A hint shown on the label. */
  help?: string;
  /** An expression of parameters only; the row is greyed while it is false. */
  enabledIf?: string;
}

export type StyleParam = StyleParamBase &
  (
    | { kind: 'number'; default: number; min: number; max: number; step: number; unit?: string }
    | { kind: 'colour'; default: string }
    | { kind: 'enum'; default: string; choices: { value: string; label: string }[] }
    | { kind: 'boolean'; default: boolean }
    | { kind: 'text'; default: string; maxLength: number }
    | { kind: 'template'; default: string; maxLength: number; purpose: string }
    | { kind: 'font'; default: string }
    | { kind: 'image'; default: string; choices: string[]; library?: boolean }
  );

export interface StyleAsset {
  file: string;
  /** Top, right, bottom, left, in source pixels. */
  slice?: [number, number, number, number];
}

export interface StyleFont {
  file: string;
  family: string;
  weight?: number;
  style?: 'normal' | 'italic';
  license: string;
}

export interface StyleAnimation {
  keyframes: string;
  on?: string;
  while?: string;
  duration: NumberValue;
  delay?: NumberValue;
  easing?: string;
  iterations?: number | 'infinite';
}

export type StyleKeyframes = Record<string, Record<string, unknown>>;

export interface StyleShadow {
  x?: NumberValue;
  y?: NumberValue;
  blur?: NumberValue;
  colour: string;
}

export interface StyleStroke {
  width: NumberValue;
  colour: string;
}

/** The node types a pack's frame is made of. */
export const NODE_TYPES = [
  'group',
  'rect',
  'ellipse',
  'polygon',
  'image',
  'text',
  'repeat',
] as const;
export type NodeType = (typeof NODE_TYPES)[number];

/** A node as authored: its type, its own properties and the shared ones, loosely typed. */
export interface StyleNode {
  type: NodeType;
  [property: string]: unknown;
}

export interface StylePackManifest {
  $schema?: string;
  format: typeof STYLE_PACK_FORMAT;
  formatVersion: number;
  id: string;
  type: StyledType;
  name: string;
  version: string;
  author: string;
  license: string;
  description?: string;
  notice?: string;
  box: {
    width: number;
    height: number;
    resize?: 'scale' | 'fill';
    minWidth?: number;
    minHeight?: number;
  };
  place: { x: number; y: number };
  params?: StyleParam[];
  vars?: Record<string, string>;
  assets?: Record<string, StyleAsset>;
  fonts?: Record<string, StyleFont>;
  keyframes?: Record<string, StyleKeyframes>;
  root: StyleNode[];
}

/** A value a parameter can hold (what the inspector stores). */
export type StyleParamValue = OptionValue;

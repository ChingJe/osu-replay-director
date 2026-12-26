/**
 * The option of a style that a parameter of its pack becomes: the same kinds, plus the pack's own
 * fonts a font parameter may take.
 */

import type { FontValue, OptionSpec } from '../styles/option-schema.ts';
import type { StyleParam } from './types.ts';

/** The option a parameter is: the same kinds, plus the pack's fonts a font parameter may take. */
export function paramSpec(param: StyleParam, packFonts: readonly string[]): OptionSpec {
  const common = {
    key: param.key,
    label: param.label,
    ...(param.group === undefined ? {} : { group: param.group }),
    ...(param.help === undefined ? {} : { help: param.help }),
    ...(param.enabledIf === undefined ? {} : { enabledIf: param.enabledIf }),
    ...(param.under === undefined ? {} : { under: param.under }),
  };
  switch (param.kind) {
    case 'number':
      return {
        ...common,
        kind: 'number',
        default: param.default,
        min: param.min,
        max: param.max,
        step: param.step,
        ...(param.unit === undefined ? {} : { unit: param.unit }),
      };
    case 'colour':
      return { ...common, kind: 'colour', default: param.default as `#${string}` };
    case 'enum':
      return { ...common, kind: 'enum', default: param.default, choices: param.choices };
    case 'boolean':
      return { ...common, kind: 'boolean', default: param.default };
    case 'text':
      return { ...common, kind: 'text', default: param.default, maxLength: param.maxLength };
    case 'template':
      return {
        ...common,
        kind: 'template',
        default: param.default,
        maxLength: param.maxLength,
        purpose: param.purpose as 'fileName',
      };
    case 'font':
      return packFonts.length === 0
        ? { ...common, kind: 'font', default: param.default as FontValue }
        : { ...common, kind: 'packFont', default: param.default, packFonts };
    case 'image':
      return {
        ...common,
        kind: 'image',
        default: param.default,
        choices: param.choices,
      };
    case 'asset':
      return { ...common, kind: 'asset', default: '', types: param.types };
  }
}

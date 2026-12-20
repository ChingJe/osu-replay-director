/**
 * Reading a layout preset's JSON (`layout-preset.json` of an `.ordlayout` file, or a layout preset saved in the
 * library): the size is checked before it is parsed, only a layout preset of the current format
 * version is read (one of the version before is upgraded first, `upgradeLayoutPreset`), and it
 * must pass `checkLayoutPreset`. A layout preset of any other version is refused.
 */

import { isPlainObject } from '../field-checks.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { checkLayoutPreset } from './check-layout-preset.ts';
import { layoutPresetPartsWithAddedOptions } from '../project-format/added-options.ts';
import { upgradeLayoutPreset } from './upgrade.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  LAYOUT_PRESET_LIMITS,
} from './layout-preset.ts';
import type { LayoutPreset } from './layout-preset.ts';

/** The format version that is upgraded when it is read. */
const UPGRADED_VERSION = 1;

/**
 * Why `value` is not a layout preset of the current format version, or null when it is one (it is not
 * checked further): not a layout preset, without a version, or made by another version.
 */
function versionProblem(value: unknown): string | null {
  if (!isPlainObject(value) || value.format !== LAYOUT_PRESET_FORMAT) {
    return 'This is not an osu-replay-director layout preset.';
  }
  const { version } = value;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return 'This layout preset has no format version this version can read.';
  }
  if (version !== LAYOUT_PRESET_FORMAT_VERSION && version !== UPGRADED_VERSION) {
    return `This layout preset was made by another version (format ${version}); this version reads format ${LAYOUT_PRESET_FORMAT_VERSION}.`;
  }
  return null;
}

/** The length of `text` in UTF-8, bytes (a lone surrogate counts as the 3 bytes of U+FFFD). */
function utf8Length(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * The preset `value` of the current format with the looks it stores completed by the options the
 * styles gained since (`addedOptionsStep`); the very value when nothing changes.
 */
function withAddedOptions(value: unknown, registry: StyleRegistry): unknown {
  if (!isPlainObject(value) || !isPlainObject(value.parts)) return value;
  const parts = layoutPresetPartsWithAddedOptions(value.parts, registry);
  return parts === value.parts ? value : { ...value, parts };
}

/**
 * The layout preset in `json`: at most `LAYOUT_PRESET_LIMITS.jsonBytes` bytes of UTF-8 (counted before it
 * is parsed), valid JSON, of the current format version and accepted by `checkLayoutPreset`.
 */
export function readLayoutPresetJson(
  json: string,
  registry: StyleRegistry = BUILTIN_STYLES,
): { layoutPreset: LayoutPreset; upgraded: boolean } | { error: string } {
  // A UTF-8 character takes at least as many bytes as UTF-16 code units, so a text longer than
  // the limit in code units is too large without counting.
  if (
    json.length > LAYOUT_PRESET_LIMITS.jsonBytes ||
    utf8Length(json) > LAYOUT_PRESET_LIMITS.jsonBytes
  ) {
    return { error: `layout-preset.json must be at most ${LAYOUT_PRESET_LIMITS.jsonBytes} bytes` };
  }
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { error: 'layout-preset.json is not valid JSON' };
  }
  const refused = versionProblem(value);
  if (refused !== null) return { error: refused };
  // Safe to read: `versionProblem` has checked it is an object with a format and a version.
  const upgraded = (value as { version: number }).version === UPGRADED_VERSION;
  if (upgraded) value = upgradeLayoutPreset(value, registry);
  else value = withAddedOptions(value, registry);
  const problem = checkLayoutPreset(value, registry);
  return problem === null ? { layoutPreset: value as LayoutPreset, upgraded } : { error: problem };
}

/**
 * How a validated style pack becomes a style of the registry: its parameters become the
 * style's options, and what it needs is the union of what the values and events it reads
 * need (derived from the pack, never declared by its author).
 */

import { BOARD_SCORES_FROM_OPTION, boardDataOptionsFor } from './board-data-options.ts';
import { LEADERBOARD_FILTER_OPTIONS } from './leaderboard-filter-options.ts';
import type { FontValue, OptionSpec } from '../styles/option-schema.ts';
import { STYLE_NEEDS } from '../styles/registry.ts';
import { packPlayerFields } from './player-reads.ts';
import type { StyleDefinition, StyleNeed } from '../styles/registry.ts';
import type { StyleParam, StylePackManifest } from './types.ts';

/** The option a parameter is: the same kinds, plus the pack's fonts a font parameter may take. */
export function paramSpec(param: StyleParam, packFonts: readonly string[]): OptionSpec {
  const common = {
    key: param.key,
    label: param.label,
    ...(param.group === undefined ? {} : { group: param.group }),
    ...(param.help === undefined ? {} : { help: param.help }),
    ...(param.enabledIf === undefined ? {} : { enabledIf: param.enabledIf }),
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

/**
 * The options of the style a manifest describes: its parameters, plus the board data (what it
 * ranks the play by, how many scores, which mods) of a style that has a board of its own. A
 * leaderboard has the mods filter and where its scores come from besides the order and size its
 * pack declares; a thumbnail has all
 * of it; a style that reads the play's place on a leaderboard (`needs` has `board`) or has a text
 * the user can write `{rank}` in has all of it too.
 */
function styleOptions(
  manifest: StylePackManifest,
  fonts: readonly string[],
  needs: readonly StyleNeed[],
): OptionSpec[] {
  const own = (manifest.params ?? []).map((param) => paramSpec(param, fonts));
  if (manifest.type === 'leaderboard') {
    return [...own, ...LEADERBOARD_FILTER_OPTIONS, BOARD_SCORES_FROM_OPTION];
  }
  const hasBoard =
    manifest.type === 'thumbnail' ||
    needs.includes('board') ||
    own.some((spec) => spec.kind === 'template');
  return hasBoard ? [...own, ...boardDataOptionsFor(own)] : own;
}

/** The needs in the order `STYLE_NEEDS` lists them. */
export function orderedNeeds(needs: ReadonlySet<StyleNeed>): StyleNeed[] {
  return STYLE_NEEDS.filter((need) => needs.has(need));
}

/** The player values the pack reads, as a part of its definition (left out when it reads none). */
function playersOf(manifest: StylePackManifest): Pick<StyleDefinition, 'players'> {
  const players = packPlayerFields(manifest);
  return players.length === 0 ? {} : { players };
}

/** The registry's style for an installed pack, identified by its archive's `sha256`. */
export function packStyleDefinition(
  manifest: StylePackManifest,
  needs: readonly StyleNeed[],
  sha256: string,
): StyleDefinition {
  const fonts = Object.keys(manifest.fonts ?? {});
  return {
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    options: styleOptions(manifest, fonts, needs),
    needs,
    ...playersOf(manifest),
    pack: {
      sha256,
      version: manifest.version,
      author: manifest.author,
      license: manifest.license,
      description: manifest.description ?? null,
      notice: manifest.notice ?? null,
      fonts: Object.values(manifest.fonts ?? {}).map((font) => ({
        family: font.family,
        license: font.license,
      })),
    },
  };
}

/** The registry's style for a built-in pack: like an installed one, without an archive behind it. */
export function builtinPackStyle(
  manifest: StylePackManifest,
  needs: readonly StyleNeed[],
): StyleDefinition {
  const fonts = Object.keys(manifest.fonts ?? {});
  return {
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    options: styleOptions(manifest, fonts, needs),
    needs,
    ...playersOf(manifest),
  };
}

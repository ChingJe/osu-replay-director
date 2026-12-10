/**
 * How a validated style pack becomes a style of the registry: its parameters become the
 * style's options, and what it needs is the union of what the values and events it reads
 * need (derived from the pack, never declared by its author).
 */

import { BOARD_SCORES_FROM_OPTION, boardDataOptionsFor } from './board-data-options.ts';
import { LEADERBOARD_FILTER_OPTIONS } from './leaderboard-filter-options.ts';
import type { OptionSpec } from '../styles/option-schema.ts';
import { paramSpec } from './param-spec.ts';
import { packPlayerFields } from './player-reads.ts';
import type { StyleDefinition, StyleNeed, StyleReads } from '../styles/registry.ts';
import type { StylePackManifest } from './types.ts';
import { noteStylePack } from './theme-reads.ts';
import { packReads } from './validate.ts';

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
  const style: StyleDefinition = {
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    options: styleOptions(manifest, fonts, needs),
    needs,
    ...playersOf(manifest),
    reads: packReads(manifest),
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
  noteStylePack(style, manifest);
  return style;
}

/**
 * The registry's style for a built-in pack: like an installed one, without an archive behind it.
 * `reads` is what the check of the pack at start noted, so it is not checked a second time.
 */
export function builtinPackStyle(
  manifest: StylePackManifest,
  needs: readonly StyleNeed[],
  reads: StyleReads,
): StyleDefinition {
  const fonts = Object.keys(manifest.fonts ?? {});
  const style: StyleDefinition = {
    id: manifest.id,
    type: manifest.type,
    name: manifest.name,
    options: styleOptions(manifest, fonts, needs),
    needs,
    ...playersOf(manifest),
    reads,
  };
  noteStylePack(style, manifest);
  return style;
}

/**
 * What the "Modified" mark compares of a project with a layout preset, and what of it a project
 * remembers from when it was made. Both go through here, so that they cannot read it differently.
 */

import type { LayoutPresetParts, MadeChanges, SkinInfo } from '@ord/core';
import { layoutPresetChanges, madeChangesOf } from '@ord/core';
import { DEFAULT_PLAYFIELD_SEED, newPlayfieldSeed, timelineStructure } from '@ord/core/edit';
import type { EditContext } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import type { StudioProject } from '../project/project.ts';
import { absentSkin } from '../skin/absent-skins.ts';
import { currentParts, partsAsApplied, rulesBaseOf } from './layout-preset-look.ts';
import type { RulesPresets } from './layout-preset-look.ts';
import { savedSkinFallback } from './saved-skin-fallback.ts';
import { UNNAMED_SKIN, nameSkinsAsSaved } from './unnamed-skins.ts';

export interface ComparedLookSource {
  readonly project: StudioProject;
  readonly prefs: Prefs;
  /** The skins of the library, as last read. */
  readonly skins: readonly SkinInfo[];
  readonly context: Pick<EditContext, 'frameMs' | 'styles' | 'facts'>;
  readonly layoutPresets: RulesPresets;
}

/**
 * The parts of the look as it is now; the time line rules are read back against the layout
 * preset the project is made with (see `rulesBaseOf`). A skin that is away and has no name that
 * is known keeps the one `saved`, what the parts are saved over or compared with, has there.
 */
export function nowPartsOf(
  { project, prefs, skins, context, layoutPresets }: ComparedLookSource,
  saved: LayoutPresetParts | null,
): LayoutPresetParts {
  // A layout preset keeps one skin and look: the first playfield clip's (the same clip the
  // gameplay switches are saved from).
  const { skinId } = newPlayfieldSeed(project.timeline, DEFAULT_PLAYFIELD_SEED).look;
  const nameOf = (id: string): string | null =>
    skins.find((entry) => entry.id === id)?.name ??
    (absentSkin(id)?.state === 'away' ? UNNAMED_SKIN : null);
  const parts = currentParts({
    project,
    prefs,
    skinName: nameOf(skinId),
    skinNameOf: nameOf,
    rules: {
      base: rulesBaseOf(project, layoutPresets, prefs),
      failed: context.facts.play.failTime !== null,
    },
    frameMs: context.frameMs,
  });
  nameSkinsAsSaved(parts, saved);
  return parts;
}

/** What core compares: `saved` is the parts of the layout preset as fitted to the project's shape. */
function comparison(saved: LayoutPresetParts, look: ComparedLookSource) {
  const { project, prefs, skins, context } = look;
  return [
    partsAsApplied(saved, prefs),
    nowPartsOf(look, saved),
    {
      structure: timelineStructure(project.timeline),
      frameMs: context.frameMs,
      timeline: project.timeline,
      skinFallback: savedSkinFallback(saved, project.timeline, skins),
      styles: context.styles,
    },
    context.styles,
  ] as const;
}

export function lookChanges(saved: LayoutPresetParts, look: ComparedLookSource) {
  return layoutPresetChanges(...comparison(saved, look), look.project.madeChanges ?? null);
}

/** Null when a project just made differs from the layout preset in nothing. */
export function lookMadeChanges(
  saved: LayoutPresetParts,
  look: ComparedLookSource,
): MadeChanges | null {
  const made = madeChangesOf(...comparison(saved, look));
  return Object.keys(made).length === 0 ? null : made;
}

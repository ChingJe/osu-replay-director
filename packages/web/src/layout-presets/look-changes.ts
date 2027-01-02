/**
 * What the "Modified" mark compares of a project with a layout preset, and what of it a project
 * remembers from when it was made. Both go through here, so that they cannot read it differently.
 */

import type { LayoutPresetParts, MadeChanges, SkinInfo } from '@ord/core';
import { layoutPresetChanges, madeChangesOf, skinByName } from '@ord/core';
import {
  DEFAULT_PLAYFIELD_SEED,
  newPlayfieldSeed,
  onSidesAsApplied,
  shapeOf,
  timelineStructure,
} from '@ord/core/edit';
import type { EditContext, PlayNumber } from '@ord/core/edit';
import type { Prefs } from '../prefs/prefs.ts';
import type { StudioProject } from '../project/project.ts';
import { absentSkin } from '../skin/absent-skins.ts';
import { currentParts, partsAsApplied, rulesBaseOf } from './layout-preset-look.ts';
import type { RulesPresets } from './layout-preset-look.ts';
import { boxesBeforeDrawing } from './places-before-drawing.ts';
import { savedSkinFallback } from './saved-skin-fallback.ts';
import { UNNAMED_SKIN, nameSkinsAsSaved } from './unnamed-skins.ts';

export interface ComparedLookSource {
  readonly project: StudioProject;
  readonly prefs: Prefs;
  /** The skins of the library, as last read. */
  readonly skins: readonly SkinInfo[];
  readonly context: Pick<EditContext, 'frameMs' | 'styles' | 'facts' | 'players'> &
    Partial<Pick<EditContext, 'resolvedRects'>>;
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
  // A layout preset keeps one skin and look of each play: the first playfield clip's (the same clip
  // the gameplay switches are saved from).
  const skinOf = (play: PlayNumber): string =>
    newPlayfieldSeed(project.timeline, DEFAULT_PLAYFIELD_SEED, play).look.skinId;
  const nameOf = (id: string): string | null =>
    skins.find((entry) => entry.id === id)?.name ??
    (absentSkin(id)?.state === 'away' ? UNNAMED_SKIN : null);
  const parts = currentParts({
    project,
    prefs,
    skinName: nameOf(skinOf(1)),
    secondSkinName: nameOf(skinOf(2)),
    players: context.players,
    skinNameOf: nameOf,
    rules: {
      base: rulesBaseOf(project, layoutPresets, prefs),
      failed: context.facts.first.play.failTime !== null,
    },
    frameMs: context.frameMs,
  });
  nameSkinsAsSaved(parts, saved);
  return parts;
}

/** What core compares: `saved` is the parts of the layout preset as fitted to the project's shape. */
function comparison(saved: LayoutPresetParts, look: ComparedLookSource) {
  const { project, prefs, skins, context } = look;
  const { timeline } = project;
  const isTwo = timeline.others !== undefined;
  const skinFallback = savedSkinFallback(saved, timeline, skins, 1);
  const secondSkinFallback = isTwo ? savedSkinFallback(saved, timeline, skins, 2) : undefined;
  const applied = partsAsApplied(saved, prefs);
  const { tracks } = applied;
  const fitted = (): LayoutPresetParts => {
    if (tracks === undefined || !isTwo) return applied;
    const boxes = boxesBeforeDrawing(context.resolvedRects ?? new Map(), timeline);
    const skinIdOf = (name: string) => skinByName(skins, name)?.id ?? null;
    const given = { skinIdOf, skinFallback, secondSkinFallback, styles: context.styles };
    return { ...applied, tracks: onSidesAsApplied(timeline, tracks, boxes, given) };
  };
  return [
    fitted(),
    nowPartsOf(look, saved),
    {
      structure: timelineStructure(timeline),
      frameMs: context.frameMs,
      timeline,
      shape: shapeOf(timeline),
      skinFallback,
      secondSkinFallback,
      styles: context.styles,
      players: context.players,
    },
    context.styles,
  ] as const;
}

export function lookChanges(saved: LayoutPresetParts, look: ComparedLookSource) {
  return layoutPresetChanges(...comparison(saved, look), look.project.madeChanges ?? null);
}

/** Null when there is nothing to remember. */
export function lookMadeChanges(
  saved: LayoutPresetParts,
  look: ComparedLookSource,
): MadeChanges | null {
  const made = madeChangesOf(...comparison(saved, look));
  return Object.keys(made).length === 0 ? null : made;
}

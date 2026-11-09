/**
 * What the preview's frame renderer has to do when the project it was made for changes: nothing
 * (the same parts), take the new scene views and data in place (they only draw cards and the
 * failure effect, which the playbacks do not go on from, so a warm-up under way is not touched),
 * or be made again (a part changed: the layout, the theme, the files, the result, the scene data
 * it already had).
 */

/** What a frame renderer was made from. */
export interface MadeFrom<Scenes, View> {
  /** The elements the clips show (`partsOf`), and everything else the look depends on. */
  readonly parts: string;
  readonly look: string;
  /** The scene data it was made with (null: none yet) and the views of the cards by key. */
  readonly scenes: Scenes | null;
  readonly views: ReadonlyMap<string, View>;
  readonly result: unknown;
}

export type PlanChange = 'none' | 'scenes' | 'all';

function sameViews<View>(a: ReadonlyMap<string, View>, b: ReadonlyMap<string, View>): boolean {
  if (a.size !== b.size) return false;
  for (const [key, view] of a) if (b.get(key) !== view) return false;
  return true;
}

/** What `next` asks of a renderer made from `made` (null: none made yet). */
export function planChange<Scenes, View>(
  made: MadeFrom<Scenes, View> | null,
  next: MadeFrom<Scenes, View>,
): PlanChange {
  if (made === null) return 'all';
  if (made.parts !== next.parts || made.look !== next.look || made.result !== next.result) {
    return 'all';
  }
  // Scene data the renderer already has is what its failure effects were made from.
  if (made.scenes !== null && made.scenes !== next.scenes) return 'all';
  return made.scenes === next.scenes && sameViews(made.views, next.views) ? 'none' : 'scenes';
}

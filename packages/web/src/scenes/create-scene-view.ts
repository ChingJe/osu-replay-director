/**
 * Makes the view of a scene from what a project or a job keeps of it (a style, its option values
 * and its theme): a card is a `ScenePackView` of its pack, built in or installed.
 */

import { boardQueryOf } from '@ord/core';
import type { SceneChoice, SceneData } from '@ord/core';
import { currentStyles, packSourceOf } from '../render/pack/installed-packs.ts';
import type { PackSource } from '../render/pack/pack-resources.ts';
import { createScenePackView } from './scene-pack-view.ts';
import type { ScenePackSource } from './scene-pack-view.ts';
import type { SceneView } from './scene-view.ts';

/**
 * The pack of scene style `styleId`: a built-in pack or an installed one; undefined for any other
 * style.
 */
export function scenePackOf(styleId: string): ScenePackSource | undefined {
  const pack = packSourceOf(styleId);
  return pack !== undefined && isScenePack(pack) ? pack : undefined;
}

// Narrowed, not copied: `programOf` keeps the compiled program by the manifest object.
function isScenePack(pack: PackSource): pack is ScenePackSource {
  return pack.manifest.scene !== undefined;
}

/**
 * Loads the pictures the scene needs (`avatar`: the library's address of the player's avatar;
 * the beatmap's background comes from `data`) and makes its view; throws for a style that
 * is neither built in nor an installed pack's (the project is resolved before, so that does not
 * happen).
 */
export async function createSceneView(
  choice: Readonly<SceneChoice>,
  data: SceneData,
  images: { avatar: string | null },
  siteKey?: string,
): Promise<SceneView> {
  const pack = scenePackOf(choice.styleId);
  if (pack !== undefined) {
    return createScenePackView(
      {
        pack,
        options: choice.options,
        theme: choice.theme,
        data,
        siteKey,
        skinId: choice.skinId,
        hiddenMods: choice.hiddenMods,
        board: boardQueryOf(currentStyles(), {
          type: pack.manifest.type,
          styleId: choice.styleId,
          options: choice.options,
        }),
      },
      { avatar: images.avatar, background: data.beatmap.backgroundUrl },
    );
  }
  throw new Error(`No drawing for the scene style ${choice.styleId}`);
}

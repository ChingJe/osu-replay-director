/**
 * Makes the view of a scene from what a project or a job keeps of it (a style and its option
 * values): a card of an installed style pack is a `ScenePackView`; a built-in card is still drawn
 * from its template (`PixiSceneView`), until the built-in cards are style packs too.
 */

import { BUILTIN_PACKS, sceneStyleTemplate } from '@ord/core';
import type { ComponentTheme, SceneChoice, SceneData } from '@ord/core';
import { installedPacks } from '../render/pack/installed-packs.ts';
import { createScenePackView } from './scene-pack-view.ts';
import type { ScenePackSource } from './scene-pack-view.ts';
import { createTemplateSceneView } from './scene-view.ts';
import type { SceneView } from './scene-view.ts';

/**
 * The pack of scene style `styleId`: a built-in pack or an installed one; undefined for any other
 * style.
 */
export function scenePackOf(styleId: string): ScenePackSource | undefined {
  const installed = installedPacks().find((entry) => entry.manifest.id === styleId);
  const pack = installed ?? BUILTIN_PACKS.find((entry) => entry.manifest.id === styleId);
  if (pack === undefined || pack.manifest.scene === undefined) return undefined;
  return {
    sha256: installed?.sha256 ?? null,
    manifest: { ...pack.manifest, scene: pack.manifest.scene },
  };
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
  theme: Readonly<ComponentTheme>,
  images: { avatar: string | null },
): Promise<SceneView> {
  const pack = scenePackOf(choice.styleId);
  if (pack !== undefined) {
    return createScenePackView(
      { pack, options: choice.options, theme, data },
      { avatar: images.avatar, background: data.beatmap.backgroundUrl },
    );
  }
  const template = sceneStyleTemplate(choice.styleId);
  if (template === null) throw new Error(`No drawing for the scene style ${choice.styleId}`);
  return createTemplateSceneView({ template, options: choice.options }, data, theme, images);
}

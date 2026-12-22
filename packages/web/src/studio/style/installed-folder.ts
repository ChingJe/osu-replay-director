/**
 * What the project does with a folder's style once the person has installed it: everything drawn
 * in a version of the folder takes the installed style (one step of the history), and the folder
 * is no longer watched. To change it again the folder is opened again.
 */

import type { InstalledStylePack, StyleFolderState } from '@ord/core';
import type { StyleLinks } from '../../project/style-links.ts';
import { swapProjectStyles } from '../../project/style-swap.ts';
import type { StudioState } from '../../project/studio-state.ts';

/**
 * Puts `pack` where the versions of `folder` are drawn, then stops watching the folder; throws,
 * still watching it, when the project refuses the change.
 */
export async function installedFolder(
  links: StyleLinks,
  state: StudioState,
  folder: StyleFolderState,
  pack: InstalledStylePack,
): Promise<void> {
  const family = new Set(Object.values(folder.families).flat());
  const to = pack.manifest.id;
  const next = swapProjectStyles(state.committed, (styleId) => (family.has(styleId) ? to : null));
  if (next !== state.committed) {
    const made = state.commit(
      { timeline: next.timeline, scenes: next.scenes, thumbnail: next.thumbnail },
      `Install ${folder.name}`,
    );
    if (!made.ok) throw new Error(made.reason);
  }
  await links.stop(folder.link);
}

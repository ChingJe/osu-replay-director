/**
 * Reading the style packs installed on this computer into the page. The studio reads the list
 * at start and each time it changes; the render window reads it before it makes each job from a
 * replay (a job made for the command line), so what a project's elements, cards and thumbnail
 * are drawn with is the installed packs there too. Reading only asks the main process for the
 * list (`stylePacks.list`); it installs and removes nothing.
 */

import { call } from '../ipc.ts';
import { setInstalledPacks, setInstalledPacksUnread } from '../render/pack/installed-packs.ts';

/** Reads the installed packs from the main process into the page. */
export async function refreshStylePacks(): Promise<void> {
  const list = await call('stylePacks.list', {}).catch((error: unknown) => {
    setInstalledPacksUnread();
    throw error;
  });
  setInstalledPacks(list);
}

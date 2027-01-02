/**
 * The library screen: every beatmap set and replay of every source (imported, and the local
 * osu! stable and lazer folders), in two tabs. The beatmaps tab lists the sets (as rows,
 * banners or a grid, the user's list style) beside the selected set's detail panel; the replays
 * tab is a table of every replay beside the selected one's panel. One filter serves both: the
 * search box (free text and `key>value` conditions), the floating filter panel and the
 * condition chips under the search bar edit it.
 *
 * The top bar also holds the import menu (files can also be dropped anywhere on the window),
 * Rescan, the manual and the settings (the gear; they open over the screen, which gets the
 * changes at once through `MountedLibrary.setPrefs`); with the osu! API, a pasted score link
 * downloads its replay. The lists follow the library: they are listed again whenever the main
 * process announces `library.changed`. With no osu! found and nothing imported, a welcome
 * with ways to start replaces the lists.
 */

import { LibraryScreen } from './screen/library-screen.ts';
import type { LibraryViewOptions, MountedLibrary } from './screen/library-types.ts';

/** Mounts the library screen into `root`. */
export function mountLibrary(root: HTMLElement, options: LibraryViewOptions): MountedLibrary {
  const lib = new LibraryScreen(root, options);
  lib.start();
  if (options.importTokens !== undefined && options.importTokens.length > 0) {
    lib.importTokens(options.importTokens);
  }
  return {
    dispose: () => lib.dispose(),
    setPrefs: (prefs) => lib.setPrefs(prefs),
    prepareMove: () => lib.prepareMove(),
    moved: (location) => lib.moved(location),
    setCard: (card) => lib.tabs.setCard(card),
    facts: () => ({
      screen: 'library',
      ready: lib.data.listed && !lib.reading,
      tab: lib.state.tab,
      choices: lib.selection.choices + lib.selection.replayChoices,
    }),
    place: () => {
      const { tab, selection, replayId } = lib.state;
      return { tab, selection, replayId };
    },
  };
}

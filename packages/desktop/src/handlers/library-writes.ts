/**
 * The channels that write into the library folder, and into which folders of it: they are refused
 * while one of those turned out to be osu!'s own (`LibraryLocationService.refuseWrites`). The
 * imports and deletes of beatmap sets, skins and replays are refused by the library itself.
 */

import type { DataPaths } from '@ord/server';
import type { IpcHandlers } from '../ipc/dispatcher.ts';

export const LIBRARY_WRITES = {
  'layoutPresets.save': ['layoutPresets'],
  'layoutPresets.writeUpgraded': ['layoutPresets'],
  'layoutPresets.rename': ['layoutPresets'],
  'layoutPresets.duplicate': ['layoutPresets'],
  'layoutPresets.delete': ['layoutPresets'],
  'layoutPresets.import': ['layoutPresets', 'assets'],
  'styleFolders.create': ['styleDrafts'],
  'styleFolders.open': ['styleDrafts'],
  'styleFolders.createLook': ['styleDrafts'],
  'styleFolders.applied': ['styleDrafts'],
  'styleFolders.useVersion': ['styleDrafts'],
  'styleFolders.saveLayout': ['styleDrafts', 'layoutPresets'],
  'styleFolders.saveToMine': ['styleDrafts', 'layoutPresets'],
  'projects.setAside': ['projects'],
  'projects.save': ['projects'],
  'projects.rename': ['projects'],
  'projects.duplicate': ['projects'],
  'projects.delete': ['projects'],
  'projects.import': ['projects', 'assets'],
  'dialog.pickAsset': ['assets'],
  'assets.removeUnused': ['assets'],
  'assets.trash': ['assets'],
  'media.import': ['assets'],
  'media.relink': ['assets'],
  'media.acceptChange': ['assets'],
  'media.removeLink': ['assets'],
  'media.copyLinked': ['assets'],
  'settings.writePortable': ['root'],
} as const satisfies { [C in keyof IpcHandlers]?: readonly (keyof DataPaths)[] };

/** `handlers` with each channel of {@link LIBRARY_WRITES} behind `refuse`, which may throw. */
export function guardLibraryWrites(
  handlers: IpcHandlers,
  refuse: (places: readonly (keyof DataPaths)[]) => Promise<void>,
): IpcHandlers {
  const guarded = { ...handlers } as Record<string, (request: unknown) => Promise<unknown>>;
  for (const [channel, places] of Object.entries(LIBRARY_WRITES)) {
    const handler = guarded[channel]!;
    guarded[channel] = async (request) => {
      await refuse(places);
      return handler(request);
    };
  }
  return guarded as unknown as IpcHandlers;
}

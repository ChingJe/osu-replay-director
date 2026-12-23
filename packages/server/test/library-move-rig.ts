import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { resolveLibraryDir } from '../src/library/library-entry.ts';
import { LibraryLocationService } from '../src/library/library-location.ts';
import type { LibraryLocationOptions } from '../src/library/library-location.ts';
import type { LibraryService } from '../src/library/library.ts';
import { openTestLibrary } from './helpers.ts';

export interface MovePlaces {
  library: LibraryService;
  settingsFile: string;
  defaultDir: string;
}

export function moveService(
  { library, settingsFile, defaultDir }: MovePlaces,
  options: Partial<LibraryLocationOptions> = {},
): LibraryLocationService {
  return new LibraryLocationService({
    library,
    settingsFile,
    defaultDir,
    fixed: false,
    memory: { confirmed: [], passedOver: null },
    cacheDir: path.join(path.dirname(settingsFile), 'cache'),
    overlapsOsu: async () => false,
    onSwitch: () => {},
    onProgress: () => {},
    warn: () => {},
    ...options,
  });
}

/** The library a start of the application opens. */
export async function openAtStart(
  settingsFile: string,
  defaultDir: string,
): Promise<LibraryService> {
  const memory = { confirmed: [], passedOver: null };
  const warn = () => {};
  const dir = await resolveLibraryDir({ settingsFile, defaultDir, fixed: false, memory, warn });
  return (await openTestLibrary(dir)).library;
}

/** The text of every file in `folders`, not through links. */
export async function textsIn(folders: readonly string[]): Promise<string[]> {
  const texts: string[] = [];
  for (const folder of folders) {
    const names = await readdir(folder, { recursive: true }).catch(() => []);
    for (const name of names) {
      const file = path.join(folder, name);
      if ((await stat(file).catch(() => null))?.isFile())
        texts.push(await readFile(file, 'latin1'));
    }
  }
  return texts;
}

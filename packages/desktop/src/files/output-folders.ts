/**
 * The folders the user chose for videos in the main process's folder picker
 * (`dialog.pickOutputFolder`), kept in a settings file of the main process. The page keeps the
 * folder of its export settings as a path and sends it with each job; a folder that is not an
 * absolute path on this computer (one on a network share) is taken only when the user chose it
 * here, so a page that was taken over cannot make the main process reach a network host of its
 * choosing.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { keepDamaged, readOwnJson, refuseLater, writeFileAtomic } from '@ord/server';

/** The settings file of the chosen folders, in the application's settings folder. */
export const OUTPUT_FOLDERS_FILE = 'output-folders.json';
/** A file without a version is one of version 1. */
const FILE_VERSION = 1;
/** Most folders kept; the folder chosen longest ago is forgotten first. */
const MAX_FOLDERS = 20;

export interface OutputFolders {
  /**
   * Remembers `folder` (just chosen in the picker), saving the file. Rejects with NEWER_VERSION for
   * the file of a newer version, which is left as it is.
   */
  add(folder: string): Promise<void>;
  /** Whether `folder` is one the user chose (exactly as the picker gave it). */
  has(folder: string): Promise<boolean>;
}

interface Stored {
  folders: string[];
  /** Fields this version does not know, written back as they came. */
  other: Record<string, unknown>;
}

function storedFromJson(value: unknown): Stored | null {
  refuseLater(value, FILE_VERSION, 'The list of your video folders');
  const { version: _, folders, ...other } = (value ?? {}) as Record<string, unknown>;
  if (!Array.isArray(folders)) return null;
  return { folders: folders.filter((folder) => typeof folder === 'string'), other };
}

export function createOutputFolders(file: string): OutputFolders {
  /** Saves run one after another, each with the list as it then is. */
  let saving: Promise<void> = Promise.resolve();
  return {
    async has(folder) {
      const read = await readOwnJson(file, storedFromJson).catch(() => null);
      return read?.state === 'ok' && read.value.folders.includes(folder);
    },
    add(folder) {
      const save = saving.then(async () => {
        const read = await readOwnJson(file, storedFromJson);
        const { folders, other } = read.state === 'ok' ? read.value : { folders: [], other: {} };
        const next = [folder, ...folders.filter((known) => known !== folder)];
        const json = { version: FILE_VERSION, folders: next.slice(0, MAX_FOLDERS), ...other };
        await mkdir(path.dirname(file), { recursive: true });
        await keepDamaged(file, storedFromJson);
        await writeFileAtomic(file, `${JSON.stringify(json, null, 2)}\n`);
      });
      // A failed save does not stop the later ones.
      saving = save.catch(() => {});
      return save;
    },
  };
}

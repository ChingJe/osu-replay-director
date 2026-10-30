/**
 * The folders the user chose for videos in the main process's folder picker
 * (`dialog.pickOutputFolder`), kept in a settings file of the main process. The page keeps the
 * folder of its export settings as a path and sends it with each job; a folder that is not an
 * absolute path on this computer (one on a network share) is taken only when the user chose it
 * here, so a page that was taken over cannot make the main process reach a network host of its
 * choosing.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The settings file of the chosen folders, in the application's settings folder. */
export const OUTPUT_FOLDERS_FILE = 'output-folders.json';
/** Most folders kept; the folder chosen longest ago is forgotten first. */
const MAX_FOLDERS = 20;

export interface OutputFolders {
  /** Remembers `folder` (just chosen in the picker), saving the file. */
  add(folder: string): Promise<void>;
  /** Whether `folder` is one the user chose (exactly as the picker gave it). */
  has(folder: string): Promise<boolean>;
}

/** The folders of `file`; none when it is missing or not of the expected form. */
async function readFolders(file: string): Promise<string[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    const folders = (parsed as { folders?: unknown } | null)?.folders;
    return Array.isArray(folders)
      ? folders.filter((folder): folder is string => typeof folder === 'string')
      : [];
  } catch {
    return [];
  }
}

/** The chosen folders kept in `file`, read when first asked. */
export function createOutputFolders(file: string): OutputFolders {
  let folders: Promise<string[]> | null = null;
  const load = () => (folders ??= readFolders(file));
  /** Saves run one after another, each with the list as it then is. */
  let saving: Promise<void> = Promise.resolve();
  return {
    async has(folder) {
      return (await load()).includes(folder);
    },
    add(folder) {
      const save = saving.then(async () => {
        const next = [folder, ...(await load()).filter((known) => known !== folder)].slice(
          0,
          MAX_FOLDERS,
        );
        folders = Promise.resolve(next);
        await mkdir(path.dirname(file), { recursive: true });
        const temporary = `${file}.tmp`;
        await writeFile(temporary, `${JSON.stringify({ folders: next }, null, 2)}\n`);
        await rename(temporary, file);
      });
      // A failed save does not stop the later ones.
      saving = save.catch(() => {});
      return save;
    },
  };
}

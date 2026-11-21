/**
 * The folder each kind of file dialog was last used in, so that choosing files of one purpose
 * (importing replays, saving a thumbnail, ...) starts where the user left off. Each purpose keeps
 * its own folder: the folder of a project file is not the folder of the pictures. The folders are
 * kept in a settings file of the main process; the video export's folder has a setting of its own.
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** The settings file of the remembered folders, in the application's settings folder. */
export const DIALOG_FOLDERS_FILE = 'dialog-folders.json';

/** What a file dialog is for; each purpose remembers a folder of its own. */
export type DialogPurpose =
  | 'import-library-files'
  | 'import-project'
  | 'export-project'
  | 'import-layout-preset'
  | 'export-layout-preset'
  | 'import-style-pack'
  | 'export-thumbnail'
  | 'import-settings'
  | 'export-settings'
  | 'add-media'
  | 'relink-media'
  | 'add-asset'
  | 'choose-ffmpeg';

export interface DialogFolders {
  /**
   * Where a dialog of `purpose` should open: the remembered folder joined with `fileName` (the
   * name suggested, if any). Undefined when no folder is remembered or it is gone, so the system
   * picks its default.
   */
  startPath(purpose: DialogPurpose, fileName?: string): Promise<string | undefined>;
  /** Remembers the folder of `file`, which the user chose in a dialog of `purpose`. */
  remember(purpose: DialogPurpose, file: string): Promise<void>;
}

async function isFolder(folder: string): Promise<boolean> {
  try {
    return (await stat(folder)).isDirectory();
  } catch {
    return false;
  }
}

/** The folders of `file` by purpose; none when it is missing or not of the expected form. */
async function readFolders(file: string): Promise<Record<string, string>> {
  try {
    const parsed: unknown = JSON.parse(await readFile(file, 'utf8'));
    const folders = (parsed as { folders?: unknown } | null)?.folders;
    if (typeof folders !== 'object' || folders === null || Array.isArray(folders)) return {};
    return Object.fromEntries(
      Object.entries(folders).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}

/** The remembered folders kept in `file`, read when first asked. */
export function createDialogFolders(file: string): DialogFolders {
  let folders: Promise<Record<string, string>> | null = null;
  const load = () => (folders ??= readFolders(file));
  /** Saves run one after another, each with the folders as they then are. */
  let saving: Promise<void> = Promise.resolve();
  return {
    async startPath(purpose, fileName) {
      const folder = (await load())[purpose];
      if (folder === undefined || !(await isFolder(folder))) return undefined;
      return fileName === undefined ? folder : path.join(folder, fileName);
    },
    remember(purpose, chosen) {
      const folder = path.dirname(chosen);
      const save = saving.then(async () => {
        const known = await load();
        if (known[purpose] === folder) return;
        const next = { ...known, [purpose]: folder };
        folders = Promise.resolve(next);
        await mkdir(path.dirname(file), { recursive: true });
        const temporary = `${file}.tmp`;
        await writeFile(temporary, `${JSON.stringify({ folders: next }, null, 2)}\n`);
        await rename(temporary, file);
      });
      // A failed save does not stop the later ones, and never fails the dialog.
      saving = save.catch(() => {});
      return save;
    },
  };
}

/** The shape of both file dialogs' options that the folders act on. */
interface WithDefaultPath {
  defaultPath?: string;
}

/**
 * The file dialogs `open` and `save` (as shown by the system), made to start in the folder last
 * used for the purpose they are shown for, and to remember the folder of the file chosen. A
 * remembered folder is joined with the file name the options suggest (a name only, not a path).
 * The folder is saved before the answer is returned; a failure to save it is ignored.
 */
export function rememberingDialogs<O extends WithDefaultPath, S extends WithDefaultPath>(
  folders: DialogFolders,
  dialogs: {
    open(options: O): Promise<string[]>;
    save(options: S): Promise<string | null>;
  },
): {
  open(options: O, purpose: DialogPurpose): Promise<string[]>;
  save(options: S, purpose: DialogPurpose): Promise<string | null>;
} {
  const withStart = async <T extends WithDefaultPath>(
    options: T,
    purpose: DialogPurpose,
  ): Promise<T> => {
    const defaultPath = await folders.startPath(purpose, options.defaultPath);
    return defaultPath === undefined ? options : { ...options, defaultPath };
  };
  const remember = async (purpose: DialogPurpose, file: string | undefined) => {
    if (file === undefined) return;
    await folders.remember(purpose, file).catch(() => {});
  };
  return {
    async open(options, purpose) {
      const files = await dialogs.open(await withStart(options, purpose));
      await remember(purpose, files[0]);
      return files;
    },
    async save(options, purpose) {
      const file = await dialogs.save(await withStart(options, purpose));
      await remember(purpose, file ?? undefined);
      return file;
    },
  };
}

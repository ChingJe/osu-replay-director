/**
 * The folder each kind of file dialog was last used in, so that choosing files of one purpose
 * (importing replays, saving a thumbnail, ...) starts where the user left off. Each purpose keeps
 * its own folder: the folder of a project file is not the folder of the pictures. The folders are
 * kept in a settings file of the main process; the video export's folder has a setting of its own.
 */
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isFolder, writeFileAtomic } from '@ord/server';

/** The settings file of the remembered folders, in the application's settings folder. */
export const DIALOG_FOLDERS_FILE = 'dialog-folders.json';

/** What a file dialog is for; each purpose remembers a folder of its own. */
export type DialogPurpose =
  | 'import-library-files'
  | 'import-project'
  | 'export-project'
  | 'export-projects-folder'
  | 'import-layout-preset'
  | 'export-layout-preset'
  | 'import-style-pack'
  | 'style-folder'
  | 'export-thumbnail'
  | 'import-settings'
  | 'export-settings'
  | 'add-media'
  | 'relink-media'
  | 'add-asset'
  | 'choose-ffmpeg';

/** The folder a purpose opens in until the user has chosen one; it need not exist yet. */
export type DialogDefaults = Partial<Record<DialogPurpose, string>>;

export interface DialogFolders {
  /**
   * Where a dialog of `purpose` should open: the remembered folder (else the purpose's default
   * folder, made when missing) joined with `fileName` (the name suggested, if any). Undefined
   * when there is neither, or the default cannot be made, so the system picks its default.
   */
  startPath(purpose: DialogPurpose, fileName?: string): Promise<string | undefined>;
  /** Remembers the folder of `file`, which the user chose in a dialog of `purpose`. */
  remember(purpose: DialogPurpose, file: string): Promise<void>;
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

/**
 * `remembered` while it is still a folder; else `fallback`, made when it is missing (a dialog
 * asked to open in a missing folder behaves differently from system to system) unless `mayMake`
 * says no.
 */
async function usableFolder(
  remembered: string | undefined,
  fallback: string | undefined,
  mayMake: (folder: string) => Promise<boolean>,
): Promise<string | undefined> {
  if (remembered !== undefined && (await isFolder(remembered))) return remembered;
  if (fallback === undefined) return undefined;
  try {
    if (!(await isFolder(fallback)) && !(await mayMake(fallback))) return undefined;
    await mkdir(fallback, { recursive: true });
  } catch {
    return undefined;
  }
  return (await isFolder(fallback)) ? fallback : undefined;
}

/**
 * The remembered folders kept in `file`, read when first asked. A purpose with a folder in
 * `defaults` opens there until the user has chosen another; `mayMake` is asked before that folder
 * is made (never in an osu! folder).
 */
export function createDialogFolders(
  file: string,
  defaults: DialogDefaults = {},
  mayMake: (folder: string) => Promise<boolean> = async () => true,
): DialogFolders {
  let folders: Promise<Record<string, string>> | null = null;
  const load = () => (folders ??= readFolders(file));
  /** Saves run one after another, each with the folders as they then are. */
  let saving: Promise<void> = Promise.resolve();
  return {
    async startPath(purpose, fileName) {
      const folder = await usableFolder((await load())[purpose], defaults[purpose], mayMake);
      if (folder === undefined) return undefined;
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
        await writeFileAtomic(file, `${JSON.stringify({ folders: next }, null, 2)}\n`);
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

/**
 * How the library compares file and folder names. Shared by the main process,
 * which builds the file indexes, and the renderer, which looks names up in
 * them: both must fold names the same way.
 */

/**
 * The form in which names are compared: Unicode NFC (names may be stored
 * decomposed) and lower case (osu! content comes from case-insensitive
 * Windows and often differs from the real names in case). Two names that fold
 * to the same string are the same name for the library.
 */
export function foldName(name: string): string {
  return name.normalize('NFC').toLowerCase();
}

/**
 * Normalises a file reference to the key format of a `FileIndex`: `/`
 * separators, no leading `./`, folded with {@link foldName}. References in
 * beatmaps and skins often use backslashes or differ from the real names in
 * case.
 */
export function fileIndexKey(name: string): string {
  return foldName(name.replaceAll('\\', '/').replace(/^(?:\.\/+)+/, ''));
}

/**
 * Looks a file reference up in a file index (`FileIndex`: each file's actual relative path by
 * its {@link fileIndexKey}), in any case and with either separator. Returns the actual path,
 * or null when there is no such file. Only the index's own keys count, so names such as
 * `constructor` never hit the prototype.
 */
export function lookupFile(files: Readonly<Record<string, string>>, name: string): string | null {
  const key = fileIndexKey(name);
  return Object.hasOwn(files, key) ? (files[key] ?? null) : null;
}

/** One folder name of a path: spaces allowed, not the characters a file name cannot have. */
const FOLDER = String.raw`[^\\/'"<>|*?:\r\n]+[\\/]`;

/**
 * The folders of an absolute path: from a Windows drive, a network share or a POSIX root (not the
 * middle of a word or a web address) up to the last separator.
 */
const FOLDER_PATH = String.raw`(?:(?<![A-Za-z])[A-Za-z]:[\\/](?:${FOLDER})*|\\\\(?:${FOLDER})+|(?<![\w.:/~\\-])/(?:${FOLDER})+)`;

/** The final name of a path. Stops at a space, a quote or a colon, as a file name in a message ends. */
const LAST_NAME = String.raw`[^\\/\s'"<>|*?:]*`;

const PATH_IN_TEXT = new RegExp(`${FOLDER_PATH}${LAST_NAME}`, 'g');

/**
 * Cuts every absolute file path in `text` down to its file name, so that a message that is
 * written to a log (or shown in a report) says which file but not where it is in the user's
 * folders. A path that ends at a folder becomes "a folder"; web addresses are left alone.
 */
export function pathsToFileNames(text: string): string {
  return text.replace(PATH_IN_TEXT, (path) => {
    const name = path.split(/[\\/]/).at(-1) ?? '';
    return name === '' ? 'a folder' : name;
  });
}

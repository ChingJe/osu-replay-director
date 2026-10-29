/**
 * How the library compares file and folder names. Shared by the main process,
 * which builds the file indexes, and the renderer, which looks names up in
 * them: both must fold names the same way.
 */

/**
 * The form in which names are compared: Unicode NFC (macOS may store names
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

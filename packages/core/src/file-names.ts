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

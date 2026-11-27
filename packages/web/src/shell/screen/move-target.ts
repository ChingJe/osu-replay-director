/**
 * Where a library move goes, as the move dialog says it: `library.checkMove` answers with the
 * folder picked, or a new folder of this name inside it when the picked one holds other
 * things. Pure.
 */

/** The folder made for the library inside a picked folder that holds other things. */
const LIBRARY_SUBFOLDER = 'osu-replay-director';

/**
 * The segments of an absolute path, either platform's: `\` and `/` both separate, empty and `.`
 * segments are dropped and `..` goes up, as the main process resolves a path it is given.
 */
function segments(folder: string): string[] {
  const result: string[] = [];
  for (const segment of folder.replaceAll('\\', '/').split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') result.pop();
    else result.push(segment);
  }
  return result;
}

/** Whether `target` (from `library.checkMove`) is the new folder inside the `picked` one. */
export function goesInside(picked: string, target: string): boolean {
  const parent = segments(target);
  if (parent.pop() !== LIBRARY_SUBFOLDER) return false;
  const chosen = segments(picked);
  return parent.length === chosen.length && parent.every((part, i) => part === chosen[i]);
}

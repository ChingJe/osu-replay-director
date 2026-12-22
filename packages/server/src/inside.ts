/** Whether a path lies inside a folder: the one rule for every check that must not be escaped. */

import path from 'node:path';

/**
 * Whether the absolute path `child` is the folder `parent` or lies inside it. A name that merely
 * starts with ".." (a folder called "..cache") is inside; a path on another drive is not.
 */
export function folderContains(
  parent: string,
  child: string,
  caseInsensitive: boolean,
  paths: path.PlatformPath = path,
): boolean {
  const norm = (p: string) => (caseInsensitive ? p.toLowerCase() : p);
  const relative = paths.relative(norm(parent), norm(child));
  if (relative === '') return true;
  if (paths.isAbsolute(relative)) return false; // another drive
  return relative !== '..' && !relative.startsWith(`..${paths.sep}`);
}

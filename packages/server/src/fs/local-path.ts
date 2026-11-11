/**
 * Whether a path is on a network share (`\\\\host\\share` or `//host/share`, also the `\\\\?\\UNC` and
 * `\\\\.\\` device forms, which start the same way): a file there is read over the network, on Windows
 * with the user's credentials. A network drive mapped to a letter looks like any other path and cannot
 * be told apart.
 */
export function isNetworkPath(file: string): boolean {
  return /^[\\/]{2}/.test(file);
}

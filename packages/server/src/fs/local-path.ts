/**
 * Whether the path the user picked is on a network share (`\\\\host\\share` or `//host/share`, also the
 * `\\\\?\\UNC` and `\\\\.\\` device forms, which start the same way): a file there is read over the
 * network, on Windows with the user's credentials, and is not linked.
 *
 * The rule is on the path that was picked, and only on it: a network drive mapped to a letter
 * looks like any other path, is accepted as one (it may be slow, and is shown offline when it does
 * not answer), and is stored as the system spells it (a mapped drive may come back as its share's
 * path). A stored path is never tested again: it is read, compared and relinked as it is.
 */
export function isNetworkPath(file: string): boolean {
  return /^[\\/]{2}/.test(file);
}

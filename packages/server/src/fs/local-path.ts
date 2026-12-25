// A file on a network share is read over the network (on Windows with the user's credentials) and
// is not linked. Only the path that was picked is tested: a mapped drive letter passes as any path.
export function isNetworkPath(file: string): boolean {
  return /^[\\/]{2}/.test(file);
}

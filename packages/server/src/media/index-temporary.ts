/**
 * The file an index is written to before it is renamed. It has the number of the request in its
 * name: an index asked for again right after a timeout is written to another file, which the
 * clean-up of the first one cannot remove from under it.
 */
export function temporaryName(out: string, id: number): string {
  return `${out}.${process.pid}.${id}.tmp`;
}

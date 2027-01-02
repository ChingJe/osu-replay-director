/**
 * Named with the request's number: an index asked for again after a timeout is written to another
 * file, which the clean-up of the first one cannot remove from under it.
 */
export function temporaryName(out: string, id: number): string {
  return `${out}.${process.pid}.${id}.tmp`;
}

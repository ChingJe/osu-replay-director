/** When a worker took a test file and when it was done with it, in calendar time (ms). */
export interface FileTime {
  readonly file: string;
  readonly startedAt: number;
  readonly endedAt: number;
}

/** One part of a run: a build, or a lane with its files. */
export interface Part {
  readonly name: string;
  readonly ms: number;
  readonly workers?: number;
  readonly files?: readonly FileTime[];
}

export function loneTail(files: readonly FileTime[]): { ms: number; files: string[] };
export function summaryLines(
  parts: readonly Part[],
  table: Readonly<Record<string, number>>,
): string[];

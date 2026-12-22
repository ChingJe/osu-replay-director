export const MAX_WORKERS: number;
export function workersAsked(value: string | undefined): { count: number; capped: boolean };
export function listArgs(args: string[]): string[];
export function filesOfList(output: string): string[];
export function lanesToRun(counts: (number | null)[]): number[];
export function gateMarkerPath(runId: string): string;
export function reportArgs(
  userArgs: string[],
  where: { outputDir: string; reportPath?: string | undefined; lane?: string | undefined },
): string[];

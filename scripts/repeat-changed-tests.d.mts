export const DEFAULT_RUNS: number;
export const DEFAULT_MAX_MINUTES: number;
export const DEFAULT_BASE: string;
export function parseArguments(
  argv: string[],
  env?: Record<string, string | undefined>,
): { runs: number; maxMinutes: number; base: string; all: boolean };
export function isUnitTestFile(file: string): boolean;
export function selectTestFiles(changed: string[]): string[];
export function repeat(plan: {
  runOnce: () => Promise<boolean>;
  runs: number;
  budgetMs: number;
  now: () => number;
  log: (message: string) => void;
}): Promise<{ ok: boolean; done: number; stoppedEarly: boolean }>;
export function changedFiles(base: string, cwd?: string): string[];

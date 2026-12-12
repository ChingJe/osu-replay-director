export const DEFAULT_BASE: string;
export function parseArguments(
  argv: string[],
  env?: Record<string, string | undefined>,
): {
  base: string;
  casesDir: string;
  cases: string | null;
  workDir: string | null;
  harness: 'checkout' | 'base';
  keep: boolean;
};
export function linkLocalData(source: string, target: string): Promise<void>;
export function removeLinkedView(view: string): Promise<void>;
export function isInside(inner: string, outer: string): boolean;
export function isInsideReal(inner: string, outer: string): Promise<boolean>;
export const HARNESS_FOLDERS: string[];
export function copyHarness(source: string, target: string): Promise<void>;

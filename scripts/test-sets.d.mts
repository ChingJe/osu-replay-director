export const UNIT_TEST_GLOBS: string[];
export const SLOW_TEST_FILES: [file: string, seconds: number][];
export const SLOW_REAL_DATA_FILES: [file: string, seconds: number][];
export const HEAVY_SECONDS: number;
export const EARLY_TEST_FILES: string[];
export function unitTestFiles(folder?: string): string[];
export function filesReadingLocalData(folder?: string): string[];
export function setArguments(
  set: 'early' | 'rest' | 'quick' | 'real-data',
  folder?: string,
): string[];

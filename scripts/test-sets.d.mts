export const UNIT_TEST_GLOBS: string[];
export const SLOW_TEST_FILES: [file: string, seconds: number][];
export const SLOW_REAL_DATA_FILES: [file: string, seconds: number][];
export function unitTestFiles(folder?: string): string[];

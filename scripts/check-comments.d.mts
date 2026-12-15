export const HEADER_LINES: number;
export function findExcuses(text: string): { line: number; word: string }[];
export function headerLength(text: string): number;
export function checkComments(input: {
  checked: Map<string, { text: string; header: boolean }>;
  config: { headers: Record<string, number>; words: Record<string, number> };
}): { kind: 'excuse' | 'header' | 'config'; message: string }[];

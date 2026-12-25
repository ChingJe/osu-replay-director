export const HEADER_LINES: number;
export const COMMENT_LINES: number;
export const LINKED_LINES: number;
export function findExcuses(text: string, file?: string): { line: number; word: string }[];
export function headerLength(text: string, file?: string): number;
export function longComments(text: string, file?: string): { line: number; lines: number }[];
export function checkComments(input: {
  checked: Map<string, { text: string; limited: boolean }>;
  config: {
    headers: Record<string, number>;
    comments: Record<string, number>;
    words: Record<string, number>;
  };
}): { kind: 'excuse' | 'length' | 'config'; message: string }[];
export function listFiles(base?: string): Promise<{ file: string; limited: boolean }[]>;

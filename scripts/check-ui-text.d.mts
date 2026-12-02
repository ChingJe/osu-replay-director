export const SHARED_PHRASES: RegExp[];
export function stringsOf(source: string): { line: number; text: string }[];
export function sharedWording(
  texts: { line: number; text: string }[],
): { line: number; phrase: string; text: string }[];
export function linesOf(markdown: string): { line: number; text: string }[];
export function applyAllowlist<T extends { line: number; phrase: string; text: string }>(
  hits: T[],
  entries: { file: string; text: string; reason: string }[],
): {
  open: T[];
  stale: { file: string; text: string; reason: string }[];
};

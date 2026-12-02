export const SHARED_PHRASES: RegExp[];
export interface Hit {
  line: number;
  phrase: string;
  text: string;
  piece: number;
  index: number;
}
export interface Entry {
  file: string;
  text: string;
  reason: string;
  count?: number;
}
export function stringsOf(source: string): { line: number; text: string }[];
export function sharedWording(texts: { line: number; text: string }[]): Hit[];
export function linesOf(markdown: string): { line: number; text: string }[];
export function applyAllowlist(
  hits: Hit[],
  entries: Entry[],
): { open: Hit[]; stale: { entry: Entry; found: number }[] };

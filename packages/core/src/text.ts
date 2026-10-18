/** Low-level helpers shared by the `.osu` and `skin.ini` line-based parsers. */

import type { Rgb } from './types.ts';

/** Splits file content into lines, dropping a leading BOM and handling CRLF. */
export function splitLines(text: string): string[] {
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return body.split(/\r\n|\n|\r/);
}

/** Returns the section name for a `[Section]` header line, otherwise null. */
export function parseSectionHeader(line: string): string | null {
  const match = /^\[([^\]]+)\]$/.exec(line);
  return match ? match[1]!.trim() : null;
}

/** Splits `Key: Value` at the first colon. Returns null when there is no colon. */
export function parseKeyValue(line: string): [key: string, value: string] | null {
  const idx = line.indexOf(':');
  if (idx < 0) return null;
  return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()];
}

/** Plain decimal notation with an optional exponent; excludes hex, binary, "Infinity" and the like. */
const DECIMAL_PATTERN = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

/** Parses a finite decimal number, returning `fallback` for missing or malformed input. */
export function parseNumber(value: string | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  const trimmed = value.trim();
  if (!DECIMAL_PATTERN.test(trimmed)) return fallback;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : fallback;
}

/** Parses an integer (truncating any fraction), returning `fallback` when malformed. */
export function parseInteger(value: string | undefined, fallback: number): number {
  const n = parseNumber(value, Number.NaN);
  return Number.isNaN(n) ? fallback : Math.trunc(n);
}

/** Parses `r,g,b` (an optional alpha component is ignored). Returns null when malformed. */
export function parseRgb(value: string): Rgb | null {
  const parts = value.split(',');
  if (parts.length < 3) return null;
  const channels: number[] = [];
  for (let i = 0; i < 3; i++) {
    const n = parseNumber(parts[i], Number.NaN);
    if (Number.isNaN(n)) return null;
    channels.push(Math.min(255, Math.max(0, Math.round(n))));
  }
  return { r: channels[0]!, g: channels[1]!, b: channels[2]! };
}

/** Converts Windows path separators in a file reference to `/`. */
export function normalizePathSeparators(value: string): string {
  return value.replaceAll('\\', '/');
}

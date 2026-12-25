// A layout preset's file text (indented JSON), refused over the size limit: a file over it would
// not be listed or imported again, so it must not be written at all.

import { LAYOUT_PRESET_LIMITS } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { OrdError } from '../errors.ts';

const MB = 1024 * 1024;

export function tooLargeTo(verb: string, bytes: number): string {
  return `This layout preset is too large to ${verb} (${(bytes / MB).toFixed(1)} MB; at most ${LAYOUT_PRESET_LIMITS.jsonBytes / MB} MB).`;
}

/** `layoutPreset` as the text of its file; BAD_REQUEST when that is over the limit. */
export function layoutPresetText(layoutPreset: Readonly<LayoutPreset>, verb: string): string {
  const text = `${JSON.stringify(layoutPreset, null, 2)}\n`;
  const bytes = Buffer.byteLength(text, 'utf-8');
  if (bytes > LAYOUT_PRESET_LIMITS.jsonBytes) {
    throw new OrdError('BAD_REQUEST', tooLargeTo(verb, bytes));
  }
  return text;
}

/**
 * The text a layout preset is written as (indented JSON), refused when it is larger than a
 * layout preset may be: a file over the limit is not listed or imported again, so it must not be
 * written at all.
 */

import { LAYOUT_PRESET_LIMITS } from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { OrdError } from '../errors.ts';

const MB = 1024 * 1024;

/** `layoutPreset` as the text of its file; BAD_REQUEST when that is over the limit. */
/** The sentence for a layout preset of `bytes` bytes that is larger than one may be. */
export function tooLargeTo(verb: string, bytes: number): string {
  return `This layout preset is too large to ${verb} (${(bytes / MB).toFixed(1)} MB; at most ${LAYOUT_PRESET_LIMITS.jsonBytes / MB} MB).`;
}

export function layoutPresetText(layoutPreset: Readonly<LayoutPreset>, verb: string): string {
  const text = `${JSON.stringify(layoutPreset, null, 2)}\n`;
  const bytes = Buffer.byteLength(text, 'utf-8');
  if (bytes > LAYOUT_PRESET_LIMITS.jsonBytes) {
    throw new OrdError('BAD_REQUEST', tooLargeTo(verb, bytes));
  }
  return text;
}

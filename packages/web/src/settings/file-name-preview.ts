/**
 * The file name template's live preview in the Video export settings: the name a made-up play
 * would get, through the same `playFileNameValues` and `formatFileName` the export queue uses,
 * and what the user should be warned about (characters removed, misspelt tokens, a name that is
 * shortened, a template that is too long to be kept).
 */

import {
  MAX_FILE_NAME_BYTES,
  MAX_FILE_NAME_LENGTH,
  MAX_TEMPLATE_LENGTH,
  formatFileName,
  playFileNameValues,
  rangeToken,
} from '@ord/core';
import type { FileNameValues, ReplayInfo } from '@ord/core';

/** A made-up replay (no real player or score) for the preview. */
const SAMPLE_REPLAY: ReplayInfo = {
  id: 'imported:0000000000000000',
  fileName: 'sample.osr',
  beatmapMd5: null,
  playerName: 'SamplePlayer',
  client: 'stable',
  version: 20260101,
  mods: [{ acronym: 'HD' }, { acronym: 'DT' }],
  timestamp: Date.UTC(2026, 9, 18, 12),
  counts: { n300: 960, n100: 21, n50: 2, geki: 0, katu: 0, miss: 1 },
  score: 0,
  maxCombo: 1200,
  perfect: false,
  pp: 412.4,
};

/** The token values of the preview's made-up play. */
export const SAMPLE_FILE_NAME_VALUES: FileNameValues = {
  ...playFileNameValues(
    { artist: 'Sample Artist', title: 'Sample Song', version: 'Insane' },
    { replay: SAMPLE_REPLAY },
  ),
  // A part of the video, to show what the token writes.
  range: rangeToken({ start: 12_000, end: 45_000 }),
};

export interface FileNamePreview {
  /** The file's name with its extension. */
  readonly fileName: string;
  /** `{…}` groups that are not tokens. */
  readonly unknownTokens: readonly string[];
  /** Characters file names cannot hold were removed. */
  readonly removedCharacters: boolean;
  /** The name was longer than file names may be here and was shortened. */
  readonly shortened: boolean;
  /** The template is longer than is kept (exports refuse it). */
  readonly templateTooLong: boolean;
}

/** The preview of `template` for `values` (the made-up play by default). */
export function fileNamePreview(
  template: string,
  values: FileNameValues = SAMPLE_FILE_NAME_VALUES,
): FileNamePreview {
  const formatted = formatFileName(template, values);
  return {
    fileName: `${formatted.name}.mp4`,
    unknownTokens: formatted.unknownTokens,
    removedCharacters: formatted.removedCharacters,
    shortened: formatted.shortened,
    templateTooLong: template.length > MAX_TEMPLATE_LENGTH,
  };
}

/** The warnings to show under the preview, in plain words; none when all is well. */
export function fileNameWarnings(preview: FileNamePreview): string[] {
  const warnings: string[] = [];
  if (preview.templateTooLong) {
    warnings.push(`The template is longer than ${MAX_TEMPLATE_LENGTH} characters.`);
  }
  if (preview.unknownTokens.length > 0) {
    const list = preview.unknownTokens.join(', ');
    warnings.push(
      `${preview.unknownTokens.length === 1 ? 'Unknown token' : 'Unknown tokens'} ${list}: left as written.`,
    );
  }
  if (preview.removedCharacters) {
    warnings.push('Characters not allowed in file names (such as / \\ : * ? " < > |) are removed.');
  }
  if (preview.shortened) {
    // A character of these languages takes three bytes.
    const threeBytes = Math.floor(MAX_FILE_NAME_BYTES / 3);
    warnings.push(
      `Names longer than ${MAX_FILE_NAME_LENGTH} characters are shortened (about ${threeBytes} in Chinese, Japanese or Korean).`,
    );
  }
  return warnings;
}

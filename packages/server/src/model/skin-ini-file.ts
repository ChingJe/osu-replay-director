/** Reading the `skin.ini` of a skin folder. */

import { OrdError } from '../errors.ts';
import { readFileWithin } from './capped-read.ts';
import { MAX_SKIN_INI_BYTES } from './limits.ts';

/**
 * The text of the `skin.ini` at `file`, or null when it is larger than the limit: `warn` is then
 * told, and the caller uses the defaults, so that a skin with an enormous `skin.ini` is treated
 * the same wherever it is read (it is not left out, and it is not parsed).
 */
export async function readSkinIni(
  file: string,
  warn: (message: string) => void,
): Promise<string | null> {
  try {
    const bytes = await readFileWithin(
      file,
      MAX_SKIN_INI_BYTES,
      () => new OrdError('FILE_TOO_LARGE', 'The skin.ini is too large to be read.'),
    );
    return new TextDecoder('utf-8').decode(bytes);
  } catch (error) {
    if (error instanceof OrdError && error.code === 'FILE_TOO_LARGE') {
      warn('A skin.ini is too large to be read; the default settings are used instead.');
      return null;
    }
    throw error;
  }
}

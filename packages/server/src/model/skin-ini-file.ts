/** Reading the `skin.ini` of a skin folder. */

import { OrdError } from '../errors.ts';
import { readFileWithin } from './capped-read.ts';
import { MAX_SKIN_INI_BYTES } from './limits.ts';

/** The text of the `skin.ini` at `file`; a file larger than the limit is refused (`FILE_TOO_LARGE`). */
export async function readSkinIni(file: string): Promise<string> {
  const bytes = await readFileWithin(
    file,
    MAX_SKIN_INI_BYTES,
    () => new OrdError('FILE_TOO_LARGE', 'The skin.ini is too large to be read.'),
  );
  return new TextDecoder('utf-8').decode(bytes);
}

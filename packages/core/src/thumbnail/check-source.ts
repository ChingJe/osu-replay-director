/** The check of a thumbnail's data source, as a project keeps it. */

import { parseLibraryId } from '../library/ids.ts';
import { fail, isMd5Hex, object, text } from '../field-checks.ts';
import type { Fields } from '../field-checks.ts';

/** Throws `Invalid` when `value` is not a `ThumbnailSource`. */
export function checkThumbnailSource(value: unknown, path: string): void {
  const kind = (value as Fields | null)?.kind;
  if (kind === 'replay') {
    const fields = object(value, path, ['kind', 'replayId']);
    const id = text(fields.replayId, `${path}.replayId`, 200);
    if (parseLibraryId(id) === null) fail(`${path}.replayId`, 'a library id');
  } else if (kind === 'beatmap') {
    const fields = object(value, path, ['kind', 'beatmap']);
    const beatmap = object(fields.beatmap, `${path}.beatmap`, ['setId', 'md5']);
    const setId = text(beatmap.setId, `${path}.beatmap.setId`, 200);
    if (parseLibraryId(setId) === null) fail(`${path}.beatmap.setId`, 'a library id');
    if (!isMd5Hex(beatmap.md5)) fail(`${path}.beatmap.md5`, 'an MD5 in lower-case hex');
  } else {
    const fields = object(value, path, ['kind']);
    if (fields.kind !== 'project') fail(`${path}.kind`, 'one of project, replay, beatmap');
  }
}

import { CHOOSE_OSU_AGAIN } from '@ord/core';
import type { MoveProblem } from '@ord/core';
import { OrdError } from '../errors.ts';
import { unreachable } from '../fs/failures.ts';
import { knownSongsText } from '../installs/known-songs.ts';

/** The error a move fails with when `library.checkMove` reports `problem`. */
export function problemError(problem: MoveProblem, place: string | null = null): OrdError {
  switch (problem) {
    case 'holdsOsu':
      return new OrdError(
        'WRITE_FAILED',
        `${place} is an osu! folder among the folders of the library that would move, so nothing was moved. Move osu! out of them first.`,
      );
    case 'songsNoAnswer':
      return unreachable(
        `${place}, an osu! Songs folder that was found before and may lead into the library,`,
        'nothing was moved',
      );
    case 'linkedFolder':
      return new OrdError(
        'WRITE_FAILED',
        `${place} is a link to another folder, whose files would not be moved, so nothing was moved. Replace the link with the folder itself, then try again.`,
      );
    case 'knownSongs':
      return new OrdError(
        'BAD_REQUEST',
        `The library cannot be inside ${knownSongsText(place!)}. Choose another folder.`,
      );
    case 'chooseOsu':
      return new OrdError('WRITE_FAILED', CHOOSE_OSU_AGAIN);
    case 'notEmpty':
      return new OrdError(
        'TARGET_NOT_EMPTY',
        place === null
          ? 'The destination folder must be empty.'
          : `${place} has a name that the library needs there, so nothing was moved. Move it to another folder or rename it, then try again.`,
      );
    case 'noSpace':
      return new OrdError('NO_SPACE', 'The drive has too little free space for the library.');
    case 'fixed':
      return new OrdError('BAD_REQUEST', 'The library folder is fixed and cannot be moved.');
    default:
      return new OrdError('BAD_REQUEST', 'The library cannot be moved to this folder.');
  }
}

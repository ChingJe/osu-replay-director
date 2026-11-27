/**
 * Paths the page names by token. The page is not trusted with paths: a file or folder the user
 * chose in one of the main process's dialogs, or dropped on the page, is kept here under a
 * random token, and the page passes the token back to have it used. A page that was taken over
 * can then only use what the user chose, never make the main process open any path it likes (on
 * Windows, a path on a network share would also send the user's credentials to that host).
 *
 * The few paths the page still sends (those it dropped, and folders it keeps in its own
 * settings) must pass {@link isLocalPath}.
 */
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { OrdError } from '@ord/server';
import { isPath } from './request-shapes.ts';

/** A token that names an offered path: 32 lower-case hex digits. */
export const OFFER_TOKEN = /^[0-9a-f]{32}$/;

export function isOfferToken(value: unknown): value is string {
  return typeof value === 'string' && OFFER_TOKEN.test(value);
}

/**
 * An absolute path on this computer: of an accepted length, without NUL, not relative, and not
 * on a network share (`\\host\share` or `//host/share`, which Windows would reach over the
 * network; also `\\?\UNC\...` and `\\.\...` device paths, which start the same way).
 *
 * A network drive mapped to a letter (`Z:\...` on Windows) or mounted into the file system
 * looks like any local path and cannot be told apart here.
 */
export function isLocalPath(value: unknown): value is string {
  return isPath(value) && path.isAbsolute(value) && !/^[\\/]{2}/.test(value);
}

/** What a dropped file on a network share is told. */
export const NETWORK_SHARE_MESSAGE =
  'Files on a network share cannot be imported; copy them to this computer first.';

export interface OfferedPaths {
  /** A new token for `file` (a path the user chose or dropped). */
  offer(file: string): string;
  /** The path `token` names; NOT_FOUND when it names none (any more). */
  path(token: string): string;
}

/**
 * A store of up to `capacity` offered paths: when a new one is offered past that, the oldest
 * token is forgotten. `missing` is the message of the NOT_FOUND for a token it does not know.
 */
export function createOfferedPaths(capacity: number, missing: string): OfferedPaths {
  const paths = new Map<string, string>();
  return {
    offer(file) {
      const token = randomBytes(16).toString('hex');
      paths.set(token, file);
      if (paths.size > capacity) paths.delete(paths.keys().next().value!);
      return token;
    },
    path(token) {
      const file = paths.get(token);
      if (file === undefined) throw new OrdError('NOT_FOUND', missing);
      return file;
    },
  };
}

// The page names paths by token, so a page that was taken over can use only what the user chose
// or dropped, never any path it likes. The few paths the page still sends must pass `isLocalPath`.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { OrdError } from '@ord/server';
import { isPath } from './request-shapes.ts';

export const OFFER_TOKEN = /^[0-9a-f]{32}$/;

export function isOfferToken(value: unknown): value is string {
  return typeof value === 'string' && OFFER_TOKEN.test(value);
}

/**
 * An absolute path not on a network share (`\\host\share`, `//host/share`, and the `\\?\UNC\...`
 * and `\\.\...` paths that start alike), which Windows would reach over the network, sending
 * the user's credentials to that host. A mapped or mounted network drive is not told apart.
 */
export function isLocalPath(value: unknown): value is string {
  return isPath(value) && path.isAbsolute(value) && !/^[\\/]{2}/.test(value);
}

export const NETWORK_SHARE_MESSAGE =
  'Files on a network share cannot be imported; copy them to this computer first.';

export interface OfferedPaths {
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

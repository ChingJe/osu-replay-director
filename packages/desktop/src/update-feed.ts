/**
 * What the check for a newer version sends its request with. A packaged build uses the same
 * network stack as the rest of the application. A development build has no release to compare
 * with and sends nothing, so that running or testing it never reaches GitHub; the tests that need
 * an answer name a file holding it (`ORD_TEST_UPDATE_RESPONSE`, never read by a packaged build).
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { UpdateFetch } from '@ord/server';

/** An answer of the releases API read from `file`, whatever is asked for. */
export function fileUpdateFeed(file: string): UpdateFetch {
  return async () => {
    const body = await readFile(file);
    return new Response(body, { status: 200 });
  };
}

/** The `updateFetch` option of the application's services; undefined means the network. */
export function updateFeedFor(
  packaged: boolean,
  env: Readonly<Record<string, string | undefined>>,
): UpdateFetch | null | undefined {
  if (packaged) return undefined;
  const file = env.ORD_TEST_UPDATE_RESPONSE;
  return file ? fileUpdateFeed(path.resolve(file)) : null;
}

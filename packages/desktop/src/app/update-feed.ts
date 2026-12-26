// A development build has no release to compare with and sends nothing, so that it never reaches
// GitHub; tests that need an answer name a file holding it (`ORD_TEST_UPDATE_RESPONSE`).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { FetchLike } from '@ord/server';

export function fileUpdateFeed(file: string): FetchLike {
  return async () => {
    const body = await readFile(file);
    return new Response(body, { status: 200 });
  };
}

/** The `updateFetch` option of the application's services; undefined means the network. */
export function updateFeedFor(
  packaged: boolean,
  env: Readonly<Record<string, string | undefined>>,
): FetchLike | null | undefined {
  if (packaged) return undefined;
  const file = env.ORD_TEST_UPDATE_RESPONSE;
  return file ? fileUpdateFeed(path.resolve(file)) : null;
}

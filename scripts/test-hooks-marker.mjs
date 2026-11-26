// A build made with `ORD_TEST_HOOKS=1` leaves an empty marker file in its output folder, and a
// build made without it removes the marker, so the folder says what it was last built as. The
// packaging script reads the markers to refuse a package that holds test-only code.
import { existsSync } from 'node:fs';
import path from 'node:path';

/** File name of the marker, in the output folder of the web and the desktop build. */
export const TEST_HOOKS_MARKER = '.test-hooks-build';

/** Whether `ORD_TEST_HOOKS=1` is set in `env`: what both builds define the flag from. */
export function testHooksRequested(env = process.env) {
  return env.ORD_TEST_HOOKS === '1';
}

/** The output folders among `folders` that were built with the test hooks. */
export function testHookBuilds(folders) {
  return folders.filter((folder) => existsSync(path.join(folder, TEST_HOOKS_MARKER)));
}

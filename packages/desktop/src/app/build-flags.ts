/**
 * What the build was made with. The bundler replaces `__ORD_TEST_HOOKS__` when `ORD_TEST_HOOKS=1`
 * is set for the build (the renderer's test hooks are built under the same variable); anywhere
 * else (unit tests, a normal build) it is not defined and the flag is off.
 */
declare const __ORD_TEST_HOOKS__: boolean | undefined;

/** Whether this is a test build, which has the audio capture. */
export function isTestHooksBuild(): boolean {
  return typeof __ORD_TEST_HOOKS__ !== 'undefined' && __ORD_TEST_HOOKS__;
}

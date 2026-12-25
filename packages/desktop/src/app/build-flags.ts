// The bundler replaces `__ORD_TEST_HOOKS__` in a build with `ORD_TEST_HOOKS=1`; anywhere else
// (unit tests, a normal build) it is not defined and the flag is off.
declare const __ORD_TEST_HOOKS__: boolean | undefined;

export function isTestHooksBuild(): boolean {
  return typeof __ORD_TEST_HOOKS__ !== 'undefined' && __ORD_TEST_HOOKS__;
}

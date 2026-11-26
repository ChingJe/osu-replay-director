// The page's code asks `__ORD_TEST_HOOKS__` (set by the build); in unit tests it is off unless a
// test stubs it on.
(globalThis as { __ORD_TEST_HOOKS__?: boolean }).__ORD_TEST_HOOKS__ = false;

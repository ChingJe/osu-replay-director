export const TEST_HOOKS_MARKER: string;
export function testHooksRequested(env?: Record<string, string | undefined>): boolean;
export function testHookBuilds(folders: string[]): string[];

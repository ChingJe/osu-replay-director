/**
 * Where the helper's build for a platform lives: one self-contained folder per .NET runtime
 * identifier (RID), holding the executable `ord-helper` (`ord-helper.exe` on Windows). The
 * build script, the application and the tests all name the folder through this module.
 */

const OS_NAMES: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'win',
  darwin: 'osx',
  linux: 'linux',
};

const ARCH_NAMES: Partial<Record<string, string>> = { x64: 'x64', arm64: 'arm64' };

/** The .NET runtime identifier for a Node platform and architecture, or null when there is none. */
export function helperRid(platform: NodeJS.Platform, arch: string): string | null {
  const os = OS_NAMES[platform];
  const cpu = ARCH_NAMES[arch];
  return os && cpu ? `${os}-${cpu}` : null;
}

/** The executable's file name in a build for `platform`. */
export function helperExecutableName(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'ord-helper.exe' : 'ord-helper';
}

// The only place that decides where the main process's own files are. The packaging step copies
// them to `process.resourcesPath`, outside the app archive, so they are plain files.
import path from 'node:path';
import { helperExecutableName, helperRid } from '@ord/server';

/**
 * `app.isPackaged` only looks at the executable's name, so a renamed Electron executable that runs
 * the repository's app folder (`process.defaultApp`) reports "packaged"; that run is not packaged.
 */
export function isPackagedBuild(isPackaged: boolean, defaultApp: boolean | undefined): boolean {
  return isPackaged && defaultApp !== true;
}

export interface AppPaths {
  webDist: string;
  builtinSkins: string;
  /** The pictures of the built-in styles. */
  builtinStyles: string;
  samples: string;
  /**
   * The helper's executable (it may be missing: the helper is optional and
   * only needed for osu!lazer folders), or null when there is no build for
   * this platform.
   */
  helper: string | null;
  icon: string;
}

export interface AppPathsContext {
  isPackaged: boolean;
  resourcesPath: string;
  repoRoot: string;
  platform?: NodeJS.Platform;
  arch?: string;
  env?: Readonly<Record<string, string | undefined>>;
}

function resolveHelper(context: AppPathsContext): string | null {
  const platform = context.platform ?? process.platform;
  const executable = helperExecutableName(platform);
  // A packaged app always runs its own helper: an environment variable must not be able to
  // swap in another program.
  if (context.isPackaged) return path.join(context.resourcesPath, 'helper', executable);
  const override = (context.env ?? process.env).ORD_HELPER_PATH;
  if (override) return path.resolve(override);
  const rid = helperRid(platform, context.arch ?? process.arch);
  if (rid === null) return null;
  return path.join(context.repoRoot, 'helpers', 'ord-helper', 'dist', rid, executable);
}

function iconFile(platform: NodeJS.Platform): string {
  return platform === 'win32' ? 'icon.ico' : path.join('png', 'icon-256.png');
}

export function resolveAppPaths(context: AppPathsContext): AppPaths {
  const helper = resolveHelper(context);
  const icon = iconFile(context.platform ?? process.platform);
  if (context.isPackaged) {
    return {
      webDist: path.join(context.resourcesPath, 'web'),
      builtinSkins: path.join(context.resourcesPath, 'builtin-skins'),
      builtinStyles: path.join(context.resourcesPath, 'builtin-styles'),
      samples: path.join(context.resourcesPath, 'samples'),
      helper,
      icon: path.join(context.resourcesPath, 'icons', icon),
    };
  }
  const packages = path.join(context.repoRoot, 'packages');
  return {
    webDist: path.join(packages, 'web', 'dist'),
    builtinSkins: path.join(packages, 'builtin-skin', 'skins'),
    builtinStyles: path.join(packages, 'builtin-skin', 'dist', 'styles'),
    samples: path.join(packages, 'builtin-skin', 'samples'),
    helper,
    icon: path.join(packages, 'desktop', 'assets', icon),
  };
}

export interface DevelopmentOverrides {
  devServerUrl: string | undefined;
  userDataDir: string | undefined;
  videoDir: string | undefined;
}

/**
 * The development overrides of `env`: all unset in a packaged build, whatever its environment
 * says, so that a variable cannot point the installed app at another page or other folders.
 */
export function developmentOverrides(
  packaged: boolean,
  env: Readonly<Record<string, string | undefined>> = process.env,
): DevelopmentOverrides {
  if (packaged) return { devServerUrl: undefined, userDataDir: undefined, videoDir: undefined };
  return {
    devServerUrl: env.ORD_DEV_SERVER_URL,
    userDataDir: env.ORD_USER_DATA_DIR,
    videoDir: env.ORD_VIDEO_DIR,
  };
}

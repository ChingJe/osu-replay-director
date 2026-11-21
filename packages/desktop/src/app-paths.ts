/**
 * The folders the main process reads its own files from: the built renderer,
 * the built-in skins, the .NET helper and the window icon. Their location depends on how the
 * app runs, and this module is the only place that decides it; everything
 * else receives the result as configuration.
 *
 * | Path           | Packaged app                  | From the repository                 |
 * | -------------- | ----------------------------- | ----------------------------------- |
 * | `webDist`      | `<resources>/web`             | `packages/web/dist`                 |
 * | `builtinSkins` | `<resources>/builtin-skins`   | `packages/builtin-skin/skins`       |
 * | `helper`       | `<resources>/helper/<exe>`    | `helpers/ord-helper/dist/<rid>/<exe>` |
 * | `icon`         | `<resources>/icons/<icon>`    | `packages/desktop/assets/<icon>`    |
 *
 * `<resources>` is Electron's `process.resourcesPath`: the packaging step
 * copies the folders there, outside the app archive, so they are plain files.
 * `<exe>` is `ord-helper` (`ord-helper.exe` on Windows) and `<rid>` the .NET
 * runtime identifier of the platform (`win-x64`, `linux-x64`, `osx-arm64`…).
 * `<icon>` is `icon.ico` on Windows and `png/icon-256.png` elsewhere (macOS
 * takes the window's icon from the app bundle and ignores it).
 * `ORD_HELPER_PATH` names another helper executable when run from the
 * repository (development and tests); a packaged app ignores it.
 */
import path from 'node:path';
import { helperExecutableName, helperRid } from '@ord/server';

/**
 * Whether this is a packaged build: Electron's `app.isPackaged`, unless the app was passed as
 * an argument to the Electron executable (`process.defaultApp`). `app.isPackaged` only looks at
 * the executable's name, so an Electron executable renamed to the product's name reports
 * "packaged" even when it runs the repository's app folder; that run still reads its files from
 * the repository and keeps the development features.
 */
export function isPackagedBuild(isPackaged: boolean, defaultApp: boolean | undefined): boolean {
  return isPackaged && defaultApp !== true;
}

export interface AppPaths {
  /** The built renderer, served under `ord://app/`. */
  webDist: string;
  /** One sub-folder per built-in skin. */
  builtinSkins: string;
  /**
   * The helper's executable (it may be missing: the helper is optional and
   * only needed for osu!lazer folders), or null when there is no build for
   * this platform.
   */
  helper: string | null;
  /** The windows' icon (see scripts/build-icons.mjs). */
  icon: string;
}

export interface AppPathsContext {
  /** Whether this is a packaged build ({@link isPackagedBuild}). */
  isPackaged: boolean;
  /** Electron's `process.resourcesPath`; only used when packaged. */
  resourcesPath: string;
  /** The repository's root folder; only used when not packaged. */
  repoRoot: string;
  /** The platform and architecture (default: this process's). */
  platform?: NodeJS.Platform;
  arch?: string;
  /** The environment, for `ORD_HELPER_PATH` when not packaged (default: this process's). */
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

/** The icon file within the icon folder, for the platform. */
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
      helper,
      icon: path.join(context.resourcesPath, 'icons', icon),
    };
  }
  const packages = path.join(context.repoRoot, 'packages');
  return {
    webDist: path.join(packages, 'web', 'dist'),
    builtinSkins: path.join(packages, 'builtin-skin', 'skins'),
    helper,
    icon: path.join(packages, 'desktop', 'assets', icon),
  };
}

/** The environment variables that only a build run from the repository reads. */
export interface DevelopmentOverrides {
  /** `ORD_DEV_SERVER_URL`: where the dev server of the pages listens. */
  devServerUrl: string | undefined;
  /** `ORD_USER_DATA_DIR`: the application's settings folder (tests keep it out of the user's). */
  userDataDir: string | undefined;
  /** `ORD_VIDEO_DIR`: the default folder for videos (tests). */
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

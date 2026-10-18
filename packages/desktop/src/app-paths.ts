/**
 * The folders the main process reads its own files from: the built renderer
 * and the built-in skins. Their location depends on how the app runs, and
 * this module is the only place that decides it; everything else receives
 * the result as configuration.
 *
 * | Folder         | Packaged app                  | From the repository                 |
 * | -------------- | ----------------------------- | ----------------------------------- |
 * | `webDist`      | `<resources>/web`             | `packages/web/dist`                 |
 * | `builtinSkins` | `<resources>/builtin-skins`   | `packages/builtin-skin/skins`       |
 *
 * `<resources>` is Electron's `process.resourcesPath`: the packaging step
 * copies the folders there, outside the app archive, so they are plain files.
 */
import path from 'node:path';

export interface AppPaths {
  /** The built renderer, served under `ord://app/`. */
  webDist: string;
  /** One sub-folder per built-in skin. */
  builtinSkins: string;
}

export interface AppPathsContext {
  /** Electron's `app.isPackaged`. */
  isPackaged: boolean;
  /** Electron's `process.resourcesPath`; only used when packaged. */
  resourcesPath: string;
  /** The repository's root folder; only used when not packaged. */
  repoRoot: string;
}

export function resolveAppPaths(context: AppPathsContext): AppPaths {
  if (context.isPackaged) {
    return {
      webDist: path.join(context.resourcesPath, 'web'),
      builtinSkins: path.join(context.resourcesPath, 'builtin-skins'),
    };
  }
  const packages = path.join(context.repoRoot, 'packages');
  return {
    webDist: path.join(packages, 'web', 'dist'),
    builtinSkins: path.join(packages, 'builtin-skin', 'skins'),
  };
}

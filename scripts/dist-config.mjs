// The packaging settings of the release builds (see scripts/dist.mjs): what goes into the
// package, where, and the targets of each platform. This is data and small pure functions, so
// that tests can check it without building anything.
//
// Targets: Windows x64 as a zip of the unpacked application (no installer: nothing is written
// outside its folder), Linux x64 as a tar.gz. Both archives hold one top-level folder, so that
// extracting one never spreads files over the folder it is extracted into; its name has the
// version, the archive's has not. The application's own folders are
// found by the packaged app in `resources/` (packages/desktop/src/app/app-paths.ts).
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { root as repositoryRoot } from './lib.mjs';

export const APP_ID = 'io.github.chingje.osu-replay-director';
export const PRODUCT_NAME = 'osu-replay-director';

/** What each platform is built for: electron-builder's name, the .NET runtime id and the targets. */
export const PLATFORMS = {
  win: {
    builder: 'WINDOWS',
    nodePlatform: 'win32',
    helperRid: 'win-x64',
    targets: ['zip'],
    helperExecutable: 'ord-helper.exe',
  },
  linux: {
    builder: 'LINUX',
    nodePlatform: 'linux',
    helperRid: 'linux-x64',
    targets: ['tar.gz'],
    helperExecutable: 'ord-helper',
  },
};

/** The platform of this machine's Node, as a key of {@link PLATFORMS}; null when none fits. */
export function hostPlatform(nodePlatform = process.platform, arch = process.arch) {
  if (arch !== 'x64') return null;
  return Object.keys(PLATFORMS).find((key) => PLATFORMS[key].nodePlatform === nodePlatform) ?? null;
}

/** The file name electron-builder gives an archive, and the name of the folder in it. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: `${ext}` is electron-builder's own macro
export function artifactName(platform, version, ext = '${ext}') {
  return `${PRODUCT_NAME}-${version}-${platform}-x64.${ext}`;
}

/** The file name of an archive in a release: the same in every version, for links to the newest. */
export function downloadName(platform, ext) {
  return `${PRODUCT_NAME}-${platform}-x64.${ext}`;
}

/**
 * Moves everything in `appOutDir` into a folder of its own, `folder`, inside it. The tar.gz
 * target of electron-builder puts the application in a folder named like the archive by itself;
 * its zip target puts the files of the folder it is given at the archive's root, so the Windows
 * build gives it a folder with that one folder in it.
 */
export async function nestInFolder(appOutDir, folder) {
  const entries = await readdir(appOutDir);
  const inner = path.join(appOutDir, folder);
  await mkdir(inner);
  for (const name of entries) await rename(path.join(appOutDir, name), path.join(inner, name));
}

/**
 * electron-builder's artifactBuildStarted hook: just before the Windows zip is made, puts the
 * unpacked application in a folder named like the zip. It cannot be done in `afterPack`, since
 * electron-builder looks for the application archive in the unpacked folder after that hook.
 * The unpacked folder is the one beside the archive, and `--dir` builds (which make no archive)
 * stay flat.
 */
export async function beforeArchive(context) {
  if (!context.file.endsWith('.zip')) return;
  const folder = path.basename(context.file, '.zip');
  await nestInFolder(path.join(path.dirname(context.file), 'win-unpacked'), folder);
}

/**
 * The Electron fuses of the packaged executable, flipped when it is built: the application is
 * only ever loaded from its own archive (and on Windows that archive's checksum is verified),
 * and the runtime ignores the switches that make Electron run other code (`ELECTRON_RUN_AS_NODE`,
 * `NODE_OPTIONS`, the Node inspector flags). Pages loaded from `file://` get no extra privileges
 * (the app serves its own pages through its own protocol). Cookies are stored encrypted. The archive checksum
 * is supported on Windows only.
 */
export function electronFuses(platform) {
  return {
    runAsNode: false,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableCookieEncryption: true,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
    enableEmbeddedAsarIntegrityValidation: platform === 'win',
  };
}

/**
 * The options of `scripts/dist.mjs` read from its command line `args` (see its usage); an
 * unknown option or a value given to one of them throws.
 */
export function distOptions(args) {
  const { values } = parseArgs({
    args,
    options: {
      dir: { type: 'boolean', default: false },
      'skip-build': { type: 'boolean', default: false },
      'allow-test-hooks': { type: 'boolean', default: false },
    },
  });
  return {
    dir: values.dir,
    skipBuild: values['skip-build'],
    allowTestHooks: values['allow-test-hooks'],
  };
}

/**
 * What `scripts/dist.mjs` passes to electron-builder's `build` for `platform`, given its
 * `Platform` and `Arch`. Without `dir` the targets are the ones of `config`; with it the only
 * target is electron-builder's `dir`, the unpacked application and no archive. The request
 * names its targets itself, so electron-builder takes it as it is and refuses its command-line
 * options (a `dir: true` among them).
 */
export function buildRequest({ platform, dir, config }, { Platform, Arch }) {
  const target = Platform[PLATFORMS[platform].builder];
  return {
    targets: dir ? target.createTarget('dir', Arch.x64) : target.createTarget(),
    config,
    publish: 'never',
  };
}

/** The built-in skins of the repository at `root`: the same for every platform. */
export function builtinSkinsFolder(root) {
  return path.join(root, 'packages', 'builtin-skin', 'skins');
}

/** The pictures of the built-in styles, made by the build: the same for every platform. */
export function builtinStylesFolder(root) {
  return path.join(root, 'packages', 'builtin-skin', 'dist', 'styles');
}

/** The folders and files of the repository the package takes its resources from. */
export function repoLayout(root, helperRid) {
  const packages = path.join(root, 'packages');
  return {
    webDist: path.join(packages, 'web', 'dist'),
    builtinSkins: builtinSkinsFolder(root),
    builtinStyles: builtinStylesFolder(root),
    samples: path.join(packages, 'builtin-skin', 'samples'),
    desktopDist: path.join(packages, 'desktop', 'dist'),
    assets: path.join(packages, 'desktop', 'assets'),
    helper: path.join(root, 'helpers', 'ord-helper', 'dist', helperRid),
    license: path.join(root, 'LICENSE'),
    notices: path.join(root, 'THIRD_PARTY_NOTICES.md'),
  };
}

/**
 * The extra resources of `config` whose source is not there or is an empty folder:
 * electron-builder only logs a warning for such a source and leaves it out of the package
 * (`app-builder-lib/out/fileMatcher.js`).
 */
export function missingResources(config) {
  return config.extraResources.filter(
    ({ from }) =>
      !existsSync(from) || (statSync(from).isDirectory() && readdirSync(from).length === 0),
  );
}

/** The `package.json` of the staged application folder: what Electron reads at start. */
export function stagedPackageJson(desktopPackage) {
  return {
    name: desktopPackage.productName,
    productName: desktopPackage.productName,
    version: desktopPackage.version,
    description: 'A replay video studio for osu!standard.',
    author: 'osu-replay-director contributors',
    homepage: 'https://github.com/ChingJe/osu-replay-director',
    license: 'MIT',
    type: 'module',
    main: desktopPackage.main,
  };
}

/**
 * The electron-builder configuration for `platform` (a key of {@link PLATFORMS}).
 *
 * The application's own code is one `app.asar`; what the app reads from disk at run time (the
 * renderer, the built-in skins, pictures and icons, the helper) is in `resources/` beside it,
 * outside the archive. The media workers start from inside it (Electron reads it for them).
 * `signAndEditExecutable` is off on Windows: it makes electron-builder download a signing
 * toolset, which needs a privilege (creating symbolic links) an ordinary Windows user may lack;
 * the icon and version information are written by the `afterPack` hook with rcedit instead.
 */
export function distConfig({
  root,
  platform,
  version,
  stageDir,
  outDir,
  electronVersion,
  electronDist,
}) {
  const info = PLATFORMS[platform];
  if (info === undefined) throw new Error(`No packaging for platform "${platform}".`);
  const layout = repoLayout(root, info.helperRid);
  return {
    appId: APP_ID,
    productName: PRODUCT_NAME,
    copyright: 'Copyright (c) osu-replay-director contributors',
    electronVersion,
    ...(electronDist === undefined ? {} : { electronDist }),
    // The interface is English only: the other languages of Chromium are not shipped.
    electronLanguages: ['en-US'],
    asar: true,
    electronFuses: electronFuses(platform),
    npmRebuild: false,
    nodeGypRebuild: false,
    compression: 'normal',
    directories: { app: stageDir, output: outDir },
    extraResources: [
      { from: layout.webDist, to: 'web' },
      { from: layout.builtinSkins, to: 'builtin-skins' },
      { from: layout.builtinStyles, to: 'builtin-styles' },
      { from: layout.samples, to: 'samples', filter: ['**/*', '!.build-stamp'] },
      // The helper is a self-contained .NET build; its debug symbols and build stamp stay out.
      { from: layout.helper, to: 'helper', filter: ['**/*', '!**/*.pdb', '!.build-stamp'] },
      { from: layout.assets, to: 'icons', filter: ['icon.ico', 'png/**/*'] },
      { from: layout.license, to: 'LICENSE' },
      { from: layout.notices, to: 'THIRD_PARTY_NOTICES.md' },
    ],
    afterPack,
    artifactBuildStarted: beforeArchive,
    win: {
      target: [{ target: 'zip', arch: ['x64'] }],
      icon: path.join(layout.assets, 'icon.ico'),
      signAndEditExecutable: false,
      artifactName: artifactName('win', version),
    },
    linux: {
      target: [{ target: 'tar.gz', arch: ['x64'] }],
      icon: path.join(layout.assets, 'png', 'icon-512.png'),
      category: 'AudioVideo',
      executableName: PRODUCT_NAME,
      synopsis: 'A replay video studio for osu!standard',
      artifactName: artifactName('linux', version),
    },
  };
}

/**
 * electron-builder's afterPack hook: drops Electron's default application (`default_app.asar`),
 * which is never loaded when the app is only loaded from its own archive, and on Windows gives the
 * executable the application's icon and version information (electron-builder's own step for it
 * is off, see {@link distConfig}).
 */
export async function afterPack(context) {
  await rm(path.join(context.appOutDir, 'resources', 'default_app.asar'), { force: true });
  if (context.electronPlatformName !== 'win32') return;
  const { rcedit } = await import('rcedit');
  const { productName, version } = context.packager.appInfo;
  const icon = path.join(repoLayout(repositoryRoot, 'win-x64').assets, 'icon.ico');
  await rcedit(path.join(context.appOutDir, `${productName}.exe`), {
    icon,
    'file-version': version,
    'product-version': version,
    'version-string': {
      FileDescription: productName,
      ProductName: productName,
      CompanyName: productName,
      InternalFilename: productName,
      OriginalFilename: `${productName}.exe`,
    },
  });
}

/**
 * The packaging settings (`scripts/dist-config.mjs`): what the release packages hold and call,
 * against where the packaged application looks for its files (`app-paths.ts`) and the targets
 * that are meant to be built.
 */
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { helperExecutableName } from '@ord/server';
import { Arch, Platform } from 'electron-builder';
import { describe, expect, it } from 'vitest';
import { resolveAppPaths } from '../../packages/desktop/src/app/app-paths.ts';

interface Resource {
  from: string;
  to: string;
  filter?: string[];
}
interface Config {
  appId: string;
  asar: boolean;
  electronFuses?: Record<string, boolean>;
  afterPack?: unknown;
  extraResources: Resource[];
  win: { target: { target: string; arch: string[] }[]; icon: string; artifactName: string };
  linux: { target: { target: string; arch: string[] }[]; icon: string; artifactName: string };
  directories: { app: string; output: string };
  [key: string]: unknown;
}
const config = (await import(new URL('../dist-config.mjs', import.meta.url).href)) as {
  PLATFORMS: Record<string, { helperRid: string; targets: string[]; nodePlatform: string }>;
  hostPlatform(platform: string, arch: string): string | null;
  stagedPackageJson(desktop: Record<string, unknown>): Record<string, unknown>;
  artifactName(platform: string, version: string, ext?: string): string;
  downloadName(platform: string, ext: string): string;
  nestInFolder(appOutDir: string, folder: string): Promise<void>;
  distConfig(options: Record<string, unknown>): Config;
  distOptions(args: string[]): { dir: boolean; skipBuild: boolean; allowTestHooks: boolean };
  missingResources(config: Config): Resource[];
  buildRequest(
    request: { platform: string; dir: boolean; config: Config },
    builder: { Platform: typeof Platform; Arch: typeof Arch },
  ): { targets: Map<Platform, Map<Arch, string[]>>; config: Config; publish: string };
};
/** electron-builder's own check of what its `build` is asked for: it throws on an option it does not take. */
const { checkBuildRequestOptions } = createRequire(
  createRequire(import.meta.url).resolve('electron-builder'),
)('app-builder-lib') as { checkBuildRequestOptions(options: object): void };

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const desktopPackage = JSON.parse(
  readFileSync(path.join(root, 'packages', 'desktop', 'package.json'), 'utf8'),
) as Record<string, unknown> & { version: string; devDependencies: { electron: string } };

function build(platform: string): Config {
  return config.distConfig({
    root,
    platform,
    version: desktopPackage.version,
    stageDir: path.join(root, 'out', 'stage'),
    outDir: path.join(root, 'out', 'release'),
    electronVersion: desktopPackage.devDependencies.electron,
  });
}

describe('the release targets', () => {
  it('are Windows x64 (a zip, no installer) and Linux x64 (a tar.gz) only', () => {
    expect(Object.keys(config.PLATFORMS).sort()).toEqual(['linux', 'win']);
    expect(config.PLATFORMS.win?.targets).toEqual(['zip']);
    expect(config.PLATFORMS.linux?.targets).toEqual(['tar.gz']);
    const win = build('win');
    const linux = build('linux');
    expect(win.win.target).toEqual([{ target: 'zip', arch: ['x64'] }]);
    expect(linux.linux.target.map((entry) => entry.target)).toEqual(['tar.gz']);
    // No installer, no self-extracting executable, no other platform.
    for (const built of [win, linux]) {
      const text = JSON.stringify(built);
      for (const banned of ['nsis', 'portable', 'squirrel', 'dmg', 'deb', 'rpm', 'appimage']) {
        expect(text.toLowerCase(), banned).not.toMatch(new RegExp(`"${banned}"`));
      }
      expect(built).not.toHaveProperty('nsis');
    }
  });

  it('are built only for the platform and architecture they run on', () => {
    expect(config.hostPlatform('win32', 'x64')).toBe('win');
    expect(config.hostPlatform('linux', 'x64')).toBe('linux');
    expect(config.hostPlatform('freebsd', 'x64')).toBeNull();
    expect(config.hostPlatform('linux', 'arm64')).toBeNull();
  });

  it('name their files with the product, the version and the platform', () => {
    expect(config.artifactName('win', '1.2.3', 'zip')).toBe(
      'osu-replay-director-1.2.3-win-x64.zip',
    );
    expect(build('win').win.artifactName).toBe(
      `osu-replay-director-${desktopPackage.version}-win-x64.\${ext}`,
    );
    expect(build('linux').linux.artifactName).toContain('-linux-x64.');
  });

  it('are released under names that stay the same in every version', () => {
    expect(config.downloadName('win', 'zip')).toBe('osu-replay-director-win-x64.zip');
    expect(config.downloadName('linux', 'tar.gz')).toBe('osu-replay-director-linux-x64.tar.gz');
  });
});

describe('the folder inside an archive', () => {
  it('is made by moving everything of the unpacked application into one folder', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'ord-nest-'));
    try {
      mkdirSync(path.join(dir, 'resources'));
      writeFileSync(path.join(dir, 'resources', 'app.asar'), 'x');
      writeFileSync(path.join(dir, 'osu-replay-director.exe'), 'x');
      await config.nestInFolder(dir, 'inner');
      expect(readdirSync(dir)).toEqual(['inner']);
      expect(readdirSync(path.join(dir, 'inner')).sort()).toEqual([
        'osu-replay-director.exe',
        'resources',
      ]);
      expect(existsSync(path.join(dir, 'inner', 'resources', 'app.asar'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('the package contents', () => {
  it('put the folders where the packaged application reads them', () => {
    const resources = '/app/resources';
    for (const key of ['win', 'linux'] as const) {
      const platform = config.PLATFORMS[key];
      const paths = resolveAppPaths({
        isPackaged: true,
        resourcesPath: resources,
        repoRoot: '/repo',
        platform: platform?.nodePlatform as NodeJS.Platform,
        arch: 'x64',
      });
      const places = new Map(build(key).extraResources.map((entry) => [entry.to, entry]));
      const target = (folder: string) =>
        path.posix.relative(resources, folder.replaceAll('\\', '/'));
      expect(places.has(target(paths.webDist)), `${key} web`).toBe(true);
      expect(places.has(target(paths.builtinSkins)), `${key} builtin skins`).toBe(true);
      expect(places.has(target(paths.builtinStyles)), `${key} builtin styles`).toBe(true);
      expect(places.get(target(paths.samples))?.filter, `${key} samples`).toEqual([
        '**/*',
        '!.build-stamp',
      ]);
      expect(places.has(path.posix.dirname(target(paths.helper ?? ''))), `${key} helper`).toBe(
        true,
      );
      expect(target(paths.icon).startsWith('icons/'), `${key} icon`).toBe(true);
      expect(places.has('icons'), `${key} icons`).toBe(true);
    }
  });

  it('name the helper build of the platform, without its symbols and build stamp', () => {
    for (const key of ['win', 'linux'] as const) {
      const platform = config.PLATFORMS[key] as { helperRid: string; nodePlatform: string };
      const helper = build(key).extraResources.find((entry) => entry.to === 'helper');
      expect(helper?.from).toBe(
        path.join(root, 'helpers', 'ord-helper', 'dist', platform.helperRid),
      );
      expect(helper?.filter).toEqual(expect.arrayContaining(['!**/*.pdb', '!.build-stamp']));
      expect(helperExecutableName(platform.nodePlatform as NodeJS.Platform)).toMatch(/^ord-helper/);
    }
  });

  it('take the icons, the licence and the notices from files that exist', () => {
    const built = build('win');
    expect(existsSync(built.win.icon)).toBe(true);
    expect(existsSync(build('linux').linux.icon)).toBe(true);
    for (const name of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
      const resource = built.extraResources.find((entry) => entry.to === name);
      expect(resource && existsSync(resource.from), name).toBe(true);
    }
  });

  it('are each refused when their source is missing or an empty folder', () => {
    const temp = mkdtempSync(path.join(tmpdir(), 'ord-dist-'));
    try {
      const made = config.distConfig({
        root: temp,
        platform: 'linux',
        version: desktopPackage.version,
        stageDir: path.join(temp, 'out', 'stage'),
        outDir: path.join(temp, 'out', 'release'),
        electronVersion: desktopPackage.devDependencies.electron,
      });
      for (const { from, to } of made.extraResources) {
        if (to === 'LICENSE' || to === 'THIRD_PARTY_NOTICES.md') {
          mkdirSync(path.dirname(from), { recursive: true });
          writeFileSync(from, 'text');
        } else {
          mkdirSync(from, { recursive: true });
          writeFileSync(path.join(from, 'file'), 'x');
        }
      }
      expect(config.missingResources(made)).toEqual([]);
      const source = (to: string) => made.extraResources.find((entry) => entry.to === to)!.from;
      rmSync(source('builtin-skins'), { recursive: true });
      rmSync(path.join(source('helper'), 'file'));
      rmSync(source('LICENSE'));
      expect(config.missingResources(made).map((entry) => entry.to)).toEqual([
        'builtin-skins',
        'helper',
        'LICENSE',
      ]);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  });

  it('packs the application into an archive, and only loads it from there', () => {
    for (const key of ['win', 'linux']) {
      const built = build(key);
      expect(built.asar).toBe(true);
      expect(built.electronFuses).toMatchObject({
        runAsNode: false,
        enableNodeOptionsEnvironmentVariable: false,
        enableNodeCliInspectArguments: false,
        enableCookieEncryption: true,
        onlyLoadAppFromAsar: true,
        grantFileProtocolExtraPrivileges: false,
      });
    }
    // The archive's checksum is checked where Electron supports it.
    expect(build('win').electronFuses?.enableEmbeddedAsarIntegrityValidation).toBe(true);
    expect(build('linux').electronFuses?.enableEmbeddedAsarIntegrityValidation).toBe(false);
  });

  it('drops the default application and brands the Windows executable after packing', () => {
    expect(typeof build('win').afterPack).toBe('function');
    expect(typeof build('linux').afterPack).toBe('function');
  });

  it('stays inside the repository', () => {
    const built = build('linux');
    expect(path.relative(root, built.directories.app).startsWith('..')).toBe(false);
    expect(path.relative(root, built.directories.output).startsWith('..')).toBe(false);
  });

  it('stage a package.json that starts the built main process and carries no dependencies', () => {
    const staged = config.stagedPackageJson(desktopPackage);
    expect(staged).toMatchObject({
      name: 'osu-replay-director',
      productName: 'osu-replay-director',
      version: desktopPackage.version,
      main: 'dist/main.mjs',
    });
    expect(staged).not.toHaveProperty('dependencies');
    expect(staged).not.toHaveProperty('devDependencies');
    expect(build('win').appId).toBe('io.github.chingje.osu-replay-director');
  });
});

describe('the command line of npm run dist', () => {
  it('reads --dir, --skip-build and --allow-test-hooks, and refuses anything else', () => {
    expect(config.distOptions([])).toEqual({
      dir: false,
      skipBuild: false,
      allowTestHooks: false,
    });
    expect(config.distOptions(['--dir', '--skip-build'])).toEqual({
      dir: true,
      skipBuild: true,
      allowTestHooks: false,
    });
    expect(config.distOptions(['--allow-test-hooks']).allowTestHooks).toBe(true);
    expect(() => config.distOptions(['--dirs'])).toThrow(/Unknown option/);
    expect(() => config.distOptions(['--dir=yes'])).toThrow();
  });

  it('with --dir asks electron-builder for the unpacked application only', () => {
    for (const platform of ['win', 'linux']) {
      const request = config.buildRequest(
        { platform, dir: true, config: build(platform) },
        { Platform, Arch },
      );
      expect(() => checkBuildRequestOptions(request)).not.toThrow();
      const builderPlatform = platform === 'win' ? Platform.WINDOWS : Platform.LINUX;
      expect([...request.targets.keys()]).toEqual([builderPlatform]);
      expect([...(request.targets.get(builderPlatform) ?? [])]).toEqual([[Arch.x64, ['dir']]]);
      expect(request.publish).toBe('never');
    }
  });

  it('without --dir leaves the targets to the configuration (the archives)', () => {
    for (const platform of ['win', 'linux']) {
      const request = config.buildRequest(
        { platform, dir: false, config: build(platform) },
        { Platform, Arch },
      );
      expect(() => checkBuildRequestOptions(request)).not.toThrow();
      const targets = [...request.targets.values()];
      expect(targets).toHaveLength(1);
      expect(targets[0]?.size).toBe(0);
      expect(request.config).toEqual(build(platform));
    }
  });
});

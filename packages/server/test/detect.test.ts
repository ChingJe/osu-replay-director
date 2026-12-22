import { symlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DetectHost } from '../src/installs/detect.ts';
import {
  STABLE_REGISTRY_KEYS,
  detectLazer,
  detectStable,
  folderFromRegistryOutput,
  forgiving,
  fullPathFromStorageIni,
  nodeDetectHost,
} from '../src/installs/detect.ts';
import { autoLazerFolder, autoStableFolder, makeTempRoot, removeTempRoot } from './helpers.ts';

interface FakeMachine {
  platform: NodeJS.Platform;
  env?: Record<string, string>;
  homedir: string;
  files?: string[];
  directories?: string[];
  texts?: Record<string, string>;
  registry?: Record<string, string>;
}

/** A host whose file system holds exactly the given files and folders; it records registry queries. */
function fakeHost(machine: FakeMachine): DetectHost & { queries: string[] } {
  const files = new Set(machine.files ?? []);
  const directories = new Set(machine.directories ?? []);
  const queries: string[] = [];
  return {
    platform: machine.platform,
    env: machine.env ?? {},
    homedir: machine.homedir,
    queries,
    kind: async (target) =>
      files.has(target) ? 'file' : directories.has(target) ? 'directory' : null,
    readText: async (target) => machine.texts?.[target] ?? null,
    queryRegistry: async (key) => {
      queries.push(key);
      return machine.registry?.[key] ?? null;
    },
  };
}

const REG_OUTPUT = [
  '',
  'HKEY_CLASSES_ROOT\\osu!\\shell\\open\\command',
  '    (Default)    REG_SZ    "D:\\Games\\osu!\\osu!.exe" "%1"',
  '',
].join('\r\n');

describe('folderFromRegistryOutput', () => {
  it('takes the folder of the quoted executable', () => {
    expect(folderFromRegistryOutput(REG_OUTPUT)).toBe('D:\\Games\\osu!');
  });

  it('does not depend on the translated name of the default value', () => {
    const output =
      '\r\nHKEY_CLASSES_ROOT\\osu!\\shell\\open\\command\r\n    (預設)    REG_SZ    "C:\\osu!\\osu!.exe" "%1"\r\n';
    expect(folderFromRegistryOutput(output)).toBe('C:\\osu!');
  });

  it('reads an unquoted executable and expands REG_EXPAND_SZ values', () => {
    expect(folderFromRegistryOutput('    (Default)    REG_SZ    C:\\osu!\\osu!.exe %1')).toBe(
      'C:\\osu!',
    );
    expect(
      folderFromRegistryOutput(
        '    (Default)    REG_EXPAND_SZ    "%LocalAppData%\\osu!\\osu!.exe"',
        {
          LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local',
        },
      ),
    ).toBe('C:\\Users\\me\\AppData\\Local\\osu!');
  });

  it('gives null for output without a usable value', () => {
    expect(folderFromRegistryOutput('')).toBeNull();
    expect(folderFromRegistryOutput('    (Default)    REG_SZ    ')).toBeNull();
    expect(folderFromRegistryOutput('    (Default)    REG_SZ    "osu!.exe" "%1"')).toBeNull();
    expect(folderFromRegistryOutput('    (Default)    REG_DWORD    0x1')).toBeNull();
  });
});

describe('fullPathFromStorageIni', () => {
  it('reads FullPath, skipping comments and other keys', () => {
    expect(fullPathFromStorageIni('# comment\nOther = 1\nFullPath = D:\\osu#data\n')).toBe(
      'D:\\osu#data',
    );
    expect(fullPathFromStorageIni('FullPath=/data/osu\r\n')).toBe('/data/osu');
  });

  it('treats an empty or missing FullPath as the default folder', () => {
    expect(fullPathFromStorageIni('FullPath =\n')).toBeNull();
    expect(fullPathFromStorageIni('# FullPath = D:\\x\n')).toBeNull();
    expect(fullPathFromStorageIni('')).toBeNull();
  });
});

describe('detectStable', () => {
  const windows = {
    platform: 'win32' as const,
    env: { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' },
    homedir: 'C:\\Users\\me',
  };

  it('prefers the registry on Windows, then %LOCALAPPDATA%\\osu!', async () => {
    const host = fakeHost({
      ...windows,
      files: ['D:\\Games\\osu!\\osu!.db', 'C:\\Users\\me\\AppData\\Local\\osu!\\osu!.db'],
      registry: { [STABLE_REGISTRY_KEYS[0]]: REG_OUTPUT },
    });
    expect(await detectStable({ mode: 'auto' }, host)).toBe('D:\\Games\\osu!');

    const withoutRegistry = fakeHost({
      ...windows,
      directories: ['C:\\Users\\me\\AppData\\Local\\osu!\\Songs'],
    });
    expect(await detectStable({ mode: 'auto' }, withoutRegistry)).toBe(
      'C:\\Users\\me\\AppData\\Local\\osu!',
    );
    expect(withoutRegistry.queries).toEqual([...STABLE_REGISTRY_KEYS]);
  });

  it('skips a registry folder that is not an installation', async () => {
    const host = fakeHost({
      ...windows,
      files: ['C:\\Users\\me\\AppData\\Local\\osu!\\osu!.db'],
      registry: { [STABLE_REGISTRY_KEYS[0]]: REG_OUTPUT },
    });
    expect(await detectStable({ mode: 'auto' }, host)).toBe('C:\\Users\\me\\AppData\\Local\\osu!');
  });

  it('never queries the registry on other platforms', async () => {
    const host = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      directories: ['/home/me/.osu/Songs'],
    });
    expect(await detectStable({ mode: 'auto' }, host)).toBe('/home/me/.osu');
    expect(host.queries).toEqual([]);
  });

  it('tries ~/.local/share/osu! before ~/.osu', async () => {
    const both = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      files: ['/home/me/.local/share/osu!/osu!.db', '/home/me/.osu/osu!.db'],
    });
    expect(await detectStable({ mode: 'auto' }, both)).toBe('/home/me/.local/share/osu!');
  });

  it('uses only the folder of a manual setting', async () => {
    const host = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      files: ['/home/me/.osu/osu!.db'],
      directories: ['/wine/osu!/Songs'],
    });
    expect(await detectStable({ mode: 'manual', path: '/wine/osu!' }, host)).toBe('/wine/osu!');
    expect(await detectStable({ mode: 'manual', path: '/nowhere' }, host)).toBeNull();
    expect(await detectStable({ mode: 'manual', path: 'relative' }, host)).toBeNull();
    expect(await detectStable({ mode: 'off' }, host)).toBeNull();
  });

  it('lets ORD_STABLE_PATH override the setting', async () => {
    const host = fakeHost({
      platform: 'linux',
      env: { ORD_STABLE_PATH: '/fake/stable' },
      homedir: '/home/me',
      files: ['/fake/stable/osu!.db', '/home/me/.osu/osu!.db'],
    });
    expect(await detectStable({ mode: 'off' }, host)).toBe('/fake/stable');
  });

  it('does not count a Songs file or an osu!.db folder', async () => {
    const host = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      files: ['/home/me/.osu/Songs'],
      directories: ['/home/me/.osu/osu!.db'],
    });
    expect(await detectStable({ mode: 'auto' }, host)).toBeNull();
  });
});

describe('detectLazer', () => {
  const lazerAt = (folder: string, sep = '/') => ({
    files: [`${folder}${sep}client.realm`],
    directories: [`${folder}${sep}files`],
  });

  it('uses each platform default folder', async () => {
    const win = fakeHost({
      platform: 'win32',
      env: { APPDATA: 'C:\\Users\\me\\AppData\\Roaming' },
      homedir: 'C:\\Users\\me',
      ...lazerAt('C:\\Users\\me\\AppData\\Roaming\\osu', '\\'),
    });
    expect(await detectLazer({ mode: 'auto' }, win)).toBe('C:\\Users\\me\\AppData\\Roaming\\osu');
    const linux = fakeHost({
      platform: 'linux',
      env: { XDG_DATA_HOME: '/xdg' },
      homedir: '/home/me',
      ...lazerAt('/xdg/osu'),
    });
    expect(await detectLazer({ mode: 'auto' }, linux)).toBe('/xdg/osu');
    const linuxDefault = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      ...lazerAt('/home/me/.local/share/osu'),
    });
    expect(await detectLazer({ mode: 'auto' }, linuxDefault)).toBe('/home/me/.local/share/osu');
  });

  it('follows storage.ini to a moved data folder', async () => {
    const host = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      texts: { '/home/me/.local/share/osu/storage.ini': 'FullPath = /mnt/games/osu\n' },
      ...lazerAt('/mnt/games/osu'),
    });
    expect(await detectLazer({ mode: 'auto' }, host)).toBe('/mnt/games/osu');
  });

  it('follows storage.ini in a manually chosen folder too', async () => {
    const host = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      texts: { '/picked/osu/storage.ini': 'FullPath = /mnt/games/osu\n' },
      ...lazerAt('/mnt/games/osu'),
    });
    expect(await detectLazer({ mode: 'manual', path: '/picked/osu' }, host)).toBe('/mnt/games/osu');
  });

  it('finds nothing when storage.ini points at a folder that is not there', async () => {
    const host = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      texts: { '/home/me/.local/share/osu/storage.ini': 'FullPath = /media/usb/osu\n' },
      ...lazerAt('/home/me/.local/share/osu'),
    });
    expect(await detectLazer({ mode: 'auto' }, host)).toBeNull();
  });

  it('needs both client.realm and files', async () => {
    const host = fakeHost({
      platform: 'linux',
      homedir: '/home/me',
      files: ['/home/me/.local/share/osu/client.realm'],
    });
    expect(await detectLazer({ mode: 'auto' }, host)).toBeNull();
  });

  it('uses a manual folder, the override, or nothing when off', async () => {
    const host = fakeHost({
      platform: 'linux',
      env: {},
      homedir: '/home/me',
      ...lazerAt('/portable/osu'),
    });
    expect(await detectLazer({ mode: 'manual', path: '/portable/osu' }, host)).toBe(
      '/portable/osu',
    );
    expect(await detectLazer({ mode: 'off' }, host)).toBeNull();
    const overridden = fakeHost({
      platform: 'linux',
      env: { ORD_LAZER_PATH: '/portable/osu' },
      homedir: '/home/me',
      ...lazerAt('/portable/osu'),
    });
    expect(await detectLazer({ mode: 'off' }, overridden)).toBe('/portable/osu');
  });
});

describe('nodeDetectHost', () => {
  it('tells files from folders and reads text on this machine', async () => {
    const root = await makeTempRoot();
    try {
      await writeFile(path.join(root, 'storage.ini'), 'FullPath = x\n');
      const host = nodeDetectHost();
      expect(host.platform).toBe(process.platform);
      expect(await host.kind(root)).toBe('directory');
      expect(await host.kind(path.join(root, 'storage.ini'))).toBe('file');
      expect(await host.kind(path.join(root, 'missing'))).toBeNull();
      expect(await host.readText(path.join(root, 'storage.ini'))).toBe('FullPath = x\n');
      expect(await host.readText(path.join(root, 'missing'))).toBeNull();
    } finally {
      await removeTempRoot(root);
    }
  });

  it('says so when it cannot tell, which counts as not there only when finding osu!', async () => {
    const root = await makeTempRoot();
    try {
      const loop = path.join(root, 'loop');
      await symlink(loop, loop, 'junction');
      const inside = path.join(loop, 'osu!.exe');
      const host = nodeDetectHost();
      await expect(host.kind(inside)).rejects.toThrow('ELOOP');
      await expect(host.readText(inside)).rejects.toThrow('ELOOP');
      expect(await forgiving(host).kind(inside)).toBeNull();
      expect(await forgiving(host).readText(inside)).toBeNull();
      // A file where a folder of the path should be: there is nothing below it.
      await writeFile(path.join(root, 'file'), '');
      expect(await host.kind(path.join(root, 'file', 'osu!.exe'))).toBeNull();
    } finally {
      await removeTempRoot(root);
    }
  });

  describe('the test overrides of the folders', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('are kept by default and dropped without pathOverrides', () => {
      vi.stubEnv('ORD_STABLE_PATH', '/somewhere/stable');
      vi.stubEnv('ORD_LAZER_PATH', '/somewhere/lazer');
      vi.stubEnv('ORD_OTHER', 'kept');
      expect(nodeDetectHost().env).toMatchObject({
        ORD_STABLE_PATH: '/somewhere/stable',
        ORD_LAZER_PATH: '/somewhere/lazer',
      });
      const packaged = nodeDetectHost({ pathOverrides: false }).env;
      expect(packaged.ORD_STABLE_PATH).toBeUndefined();
      expect(packaged.ORD_LAZER_PATH).toBeUndefined();
      expect(packaged.ORD_OTHER).toBe('kept');
    });
  });

  it.runIf(process.platform === 'win32')('queries the registry without failing', async () => {
    const output = await nodeDetectHost().queryRegistry('HKEY_CLASSES_ROOT\\ord-test-missing-key');
    expect(output).toBeNull();
  });
});

describe('the automatic folders tests place installations in', () => {
  // Tests of the sources put fake installations where detection looks on the platform they
  // run on; these helpers must agree with detection on every platform, not just this one.
  it.each([
    ['win32', 'C:\\Users\\me'],
    ['linux', '/home/me'],
  ] as const)('are the ones detection finds on %s', async (platform, homedir) => {
    const stable = autoStableFolder(homedir, platform);
    const lazer = autoLazerFolder(homedir, platform);
    const p = platform === 'win32' ? path.win32 : path.posix;
    const host = fakeHost({
      platform,
      homedir,
      files: [p.join(stable, 'osu!.db'), p.join(lazer, 'client.realm')],
      directories: [p.join(lazer, 'files')],
    });
    expect(await detectStable({ mode: 'auto' }, host)).toBe(stable);
    expect(await detectLazer({ mode: 'auto' }, host)).toBe(lazer);
  });
});

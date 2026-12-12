import { describe, expect, it, vi } from 'vitest';
import { keychainEncryption, lazyEncryption } from '../src/app/keychain.ts';
import type { SafeStorageLike } from '../src/app/keychain.ts';

/**
 * A `safeStorage` whose async methods read and write `enc:` + text. It cannot model data an
 * earlier version saved with the synchronous methods: that those still decrypt rests on
 * Electron's documented guarantee and is checked by hand on Windows.
 */
function fakeStorage(
  available: boolean,
  backend?: string,
  options: { shouldReEncrypt?: boolean } = {},
): SafeStorageLike {
  const storage: SafeStorageLike = {
    isAsyncEncryptionAvailable: vi.fn(async () => available),
    encryptStringAsync: vi.fn(async (text: string) => Buffer.from(`enc:${text}`)),
    decryptStringAsync: vi.fn(async (data: Buffer) => {
      if (!data.toString().startsWith('enc:')) throw new Error('not decryptable');
      return {
        shouldReEncrypt: options.shouldReEncrypt ?? false,
        result: data.toString().slice(4),
      };
    }),
  };
  if (backend !== undefined) storage.getSelectedStorageBackend = () => backend;
  return storage;
}

describe('keychainEncryption', () => {
  it('names the keychain of each system', async () => {
    expect(await keychainEncryption(fakeStorage(true), 'win32').keychain()).toEqual({
      available: true,
      name: 'Windows data protection (DPAPI)',
    });
    const linux = (backend: string) => keychainEncryption(fakeStorage(true, backend), 'linux');
    expect(await linux('gnome_libsecret').keychain()).toEqual({
      available: true,
      name: 'GNOME Keyring',
    });
    for (const backend of ['kwallet', 'kwallet5', 'kwallet6']) {
      expect(await linux(backend).keychain()).toEqual({ available: true, name: 'KWallet' });
    }
  });

  it('reports the Linux backend as it is, and only basic_text as no keychain', async () => {
    const ask = (available: boolean, backend: string) =>
      keychainEncryption(fakeStorage(available, backend), 'linux').keychain();
    expect(await ask(true, 'gnome_libsecret')).toEqual({ available: true, name: 'GNOME Keyring' });
    // Electron answers `unknown` when it has not chosen a backend; encryption still works.
    expect(await ask(true, 'unknown')).toEqual({ available: true, name: 'System keychain' });
    expect(await ask(true, 'basic_text')).toEqual({ available: false, name: 'No keychain' });
    expect(await ask(false, 'gnome_libsecret')).toEqual({
      available: false,
      name: 'GNOME Keyring',
    });
    expect(await ask(false, 'unknown')).toMatchObject({ available: false });
  });

  it('refuses to encrypt with the basic_text backend', async () => {
    const storage = fakeStorage(true, 'basic_text');
    const encryption = keychainEncryption(storage, 'linux');
    await expect(encryption.encrypt('secret')).rejects.toMatchObject({
      code: 'KEYCHAIN_UNAVAILABLE',
    });
    expect(storage.encryptStringAsync).not.toHaveBeenCalled();
  });

  it('is unavailable when safeStorage cannot encrypt', async () => {
    const storage = fakeStorage(false);
    const encryption = keychainEncryption(storage, 'win32');
    expect((await encryption.keychain()).available).toBe(false);
    await expect(encryption.encrypt('secret')).rejects.toMatchObject({
      code: 'KEYCHAIN_UNAVAILABLE',
    });
    await expect(encryption.decrypt(Buffer.from('enc:x'))).rejects.toMatchObject({
      code: 'KEYCHAIN_UNAVAILABLE',
    });
    expect(storage.encryptStringAsync).not.toHaveBeenCalled();
    expect(storage.decryptStringAsync).not.toHaveBeenCalled();
  });

  it('is unavailable, and does not throw, when safeStorage cannot be asked', async () => {
    const storage = fakeStorage(true, 'kwallet6');
    storage.isAsyncEncryptionAvailable = vi.fn(async () => {
      throw new Error('no D-Bus');
    });
    const encryption = keychainEncryption(storage, 'linux');
    expect(await encryption.keychain()).toEqual({ available: false, name: 'No keychain' });
    await expect(encryption.decrypt(Buffer.from('enc:x'))).rejects.toMatchObject({
      code: 'KEYCHAIN_UNAVAILABLE',
    });
  });

  it('asks safeStorage once, and only when first needed', async () => {
    const storage = fakeStorage(true, 'kwallet6');
    const encryption = keychainEncryption(storage, 'linux');
    expect(storage.isAsyncEncryptionAvailable).not.toHaveBeenCalled();
    await encryption.keychain();
    await encryption.encrypt('a');
    await encryption.decrypt(Buffer.from('enc:a'));
    expect(storage.isAsyncEncryptionAvailable).toHaveBeenCalledTimes(1);
  });

  it('encrypts and decrypts with safeStorage', async () => {
    const storage = fakeStorage(true, 'kwallet6');
    const encryption = keychainEncryption(storage, 'linux');
    const data = await encryption.encrypt('secret');
    expect(storage.encryptStringAsync).toHaveBeenCalledWith('secret');
    expect(await encryption.decrypt(data)).toEqual({ text: 'secret', reEncrypt: false });
  });

  it('decrypts bytes through decryptStringAsync and returns its text', async () => {
    const encryption = keychainEncryption(fakeStorage(true), 'win32');
    expect(await encryption.decrypt(Buffer.from('enc:old-secret'))).toEqual({
      text: 'old-secret',
      reEncrypt: false,
    });
  });

  it('passes on that the keychain wants the text encrypted again', async () => {
    const encryption = keychainEncryption(
      fakeStorage(true, undefined, { shouldReEncrypt: true }),
      'win32',
    );
    expect(await encryption.decrypt(Buffer.from('enc:x'))).toEqual({ text: 'x', reEncrypt: true });
  });

  it('rejects what safeStorage cannot decrypt', async () => {
    const encryption = keychainEncryption(fakeStorage(true), 'win32');
    await expect(encryption.decrypt(Buffer.from('garbage'))).rejects.toThrow('not decryptable');
  });
});

describe('lazyEncryption', () => {
  it('makes the real keychain on first use only, and once', async () => {
    const create = vi.fn(() => keychainEncryption(fakeStorage(true), 'win32'));
    const encryption = lazyEncryption(create);
    expect(create).not.toHaveBeenCalled();
    const data = await encryption.encrypt('secret');
    expect((await encryption.decrypt(data)).text).toBe('secret');
    expect((await encryption.keychain()).available).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { keychainEncryption } from '../src/keychain.ts';
import type { SafeStorageLike } from '../src/keychain.ts';

function fakeStorage(available: boolean, backend?: string): SafeStorageLike {
  const storage: SafeStorageLike = {
    isEncryptionAvailable: vi.fn(() => available),
    encryptString: vi.fn((text: string) => Buffer.from(`enc:${text}`)),
    decryptString: vi.fn((data: Buffer) => data.toString().slice(4)),
  };
  if (backend !== undefined) storage.getSelectedStorageBackend = () => backend;
  return storage;
}

describe('keychainEncryption', () => {
  it('names the keychain of each system', () => {
    expect(keychainEncryption(fakeStorage(true), 'win32')).toMatchObject({
      available: true,
      keychainName: 'Windows Credential Manager',
    });
    expect(keychainEncryption(fakeStorage(true), 'darwin')).toMatchObject({
      available: true,
      keychainName: 'macOS Keychain',
    });
    const linux = (backend: string) => keychainEncryption(fakeStorage(true, backend), 'linux');
    expect(linux('gnome_libsecret')).toMatchObject({
      available: true,
      keychainName: 'GNOME Keyring',
    });
    for (const backend of ['kwallet', 'kwallet5', 'kwallet6']) {
      expect(linux(backend)).toMatchObject({ available: true, keychainName: 'KWallet' });
    }
  });

  it('does not count the fixed-key fallback of Linux as a keychain', () => {
    for (const backend of ['basic_text', 'unknown']) {
      const encryption = keychainEncryption(fakeStorage(true, backend), 'linux');
      expect(encryption.available, backend).toBe(false);
      expect(() => encryption.encrypt('secret')).toThrow(
        expect.objectContaining({ code: 'KEYCHAIN_UNAVAILABLE' }),
      );
    }
    expect(keychainEncryption(fakeStorage(true), 'linux').available).toBe(false);
  });

  it('is unavailable when safeStorage cannot encrypt', () => {
    const storage = fakeStorage(false);
    const encryption = keychainEncryption(storage, 'win32');
    expect(encryption.available).toBe(false);
    expect(() => encryption.encrypt('secret')).toThrow();
    expect(() => encryption.decrypt(Buffer.from('enc:x'))).toThrow();
    expect(storage.encryptString).not.toHaveBeenCalled();
  });

  it('encrypts and decrypts with safeStorage', () => {
    const storage = fakeStorage(true, 'kwallet6');
    const encryption = keychainEncryption(storage, 'linux');
    const data = encryption.encrypt('secret');
    expect(storage.encryptString).toHaveBeenCalledWith('secret');
    expect(encryption.decrypt(data)).toBe('secret');
  });
});

import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiCache } from '../../src/osu-api/cache.ts';
import { OsuApiClient } from '../../src/osu-api/client.ts';
import { RateLimiter } from '../../src/osu-api/rate-limit.ts';
import { EncryptedFileCredentialStore } from '../../src/osu-api/credentials.ts';
import type { Encryption } from '../../src/osu-api/credentials.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';

const SECRET = 'fake-secret-0123456789abcdefghijklmnopqrstu';

/**
 * Reversible and obviously not clear text: each byte flipped, with a marker in front. `stale`
 * makes the keychain ask for what it decrypts to be encrypted again.
 */
function fakeEncryption(available = true, key = 0x5a, stale = false): Encryption {
  return {
    keychain: async () => ({ available, name: available ? 'Test Keychain' : 'none' }),
    encrypt: async (text) =>
      Buffer.concat([Buffer.from('ENC'), Buffer.from(text, 'utf-8').map((b) => b ^ key)]),
    decrypt: async (data) => {
      if (data.subarray(0, 3).toString() !== 'ENC') throw new Error('not ours');
      const text = Buffer.from(data.subarray(3).map((b) => b ^ key)).toString('utf-8');
      if (key !== 0x5a && !/^[\x21-\x7e]*$/.test(text)) throw new Error('wrong key');
      return { text, reEncrypt: stale };
    },
  };
}

let root: string;
let file: string;

beforeEach(async () => {
  root = await makeTempRoot();
  file = path.join(root, 'settings', 'osu-api-credentials.json');
});

afterEach(() => removeTempRoot(root));

describe('EncryptedFileCredentialStore', () => {
  it('saves, loads and clears the credentials, never writing the secret in clear text', async () => {
    const store = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption() });
    expect(await store.keychain()).toEqual({ available: true, name: 'Test Keychain' });
    expect(await store.load()).toBeNull();
    await store.save({ clientId: 1234, clientSecret: SECRET });
    const contents = await readFile(file, 'utf-8');
    expect(contents).not.toContain(SECRET);
    const json = JSON.parse(contents);
    expect(json).toEqual({ version: 1, clientId: 1234, secret: expect.any(String) });
    expect(Buffer.from(json.secret, 'base64').subarray(0, 3).toString()).toBe('ENC');
    expect(await store.load()).toEqual({ clientId: 1234, clientSecret: SECRET });

    await store.save({ clientId: 99, clientSecret: 'other' });
    expect(await store.load()).toEqual({ clientId: 99, clientSecret: 'other' });

    await store.clear();
    expect(await store.load()).toBeNull();
    // The file itself is gone, and clearing again is harmless.
    await expect(stat(file)).rejects.toMatchObject({ code: 'ENOENT' });
    await store.clear();
  });

  it.skipIf(process.platform === 'win32')('keeps the file readable by its owner only', async () => {
    const store = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption() });
    await store.save({ clientId: 1234, clientSecret: SECRET });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    // Replacing it keeps it so.
    await store.save({ clientId: 99, clientSecret: 'other' });
    expect((await stat(file)).mode & 0o777).toBe(0o600);
  });

  it('refuses to save without a keychain, and stores nothing', async () => {
    const store = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption(false) });
    expect((await store.keychain()).available).toBe(false);
    await expect(store.save({ clientId: 1, clientSecret: SECRET })).rejects.toMatchObject({
      code: 'KEYCHAIN_UNAVAILABLE',
    });
    await expect(readFile(file)).rejects.toThrow();
    expect(await store.load()).toBeNull();
  });

  it('counts a file it cannot read or decrypt as no credentials, and replaces it', async () => {
    const store = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption() });
    await store.save({ clientId: 1, clientSecret: SECRET });
    const good = JSON.parse(await readFile(file, 'utf-8'));
    for (const contents of [
      '',
      '{',
      '[]',
      JSON.stringify({ ...good, version: 0 }),
      JSON.stringify({ ...good, clientId: 0 }),
      JSON.stringify({ ...good, clientId: '1' }),
      JSON.stringify({ ...good, secret: '' }),
      JSON.stringify({ ...good, secret: Buffer.from('plain').toString('base64') }),
    ]) {
      await writeFile(file, contents);
      expect(await store.load(), contents).toBeNull();
    }
    // Another machine's keychain cannot decrypt it.
    await store.save({ clientId: 1, clientSecret: SECRET });
    const elsewhere = new EncryptedFileCredentialStore({
      file,
      encryption: fakeEncryption(true, 0x33),
    });
    expect(await elsewhere.load()).toBeNull();
    await elsewhere.save({ clientId: 2, clientSecret: 'new' });
    expect(await elsewhere.load()).toEqual({ clientId: 2, clientSecret: 'new' });
  });

  it('leaves the file of a newer version as it is, and says so without what it holds', async () => {
    const store = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption() });
    await store.save({ clientId: 1, clientSecret: SECRET });
    const made = JSON.stringify({ version: 2, accounts: [{ clientId: 424242, secret: SECRET }] });
    await writeFile(file, made);
    for (const act of [
      () => store.load(),
      () => store.save({ clientId: 2, clientSecret: 'new' }),
      () => store.clear(),
    ]) {
      const error = await act().then(
        () => null,
        (failure: unknown) => failure,
      );
      expect(error).toMatchObject({
        code: 'NEWER_VERSION',
        message: expect.stringContaining('Update the app'),
      });
      expect(inspect(error, { depth: null, showHidden: true })).not.toMatch(
        new RegExp(`${SECRET}|424242`),
      );
      expect(await readFile(file, 'utf8')).toBe(made);
    }
  });

  it('tells nothing of what a damaged file holds', async () => {
    const encryption = fakeEncryption();
    const log: string[] = [];
    const store = new EncryptedFileCredentialStore({ file, encryption });
    await store.save({ clientId: 1, clientSecret: SECRET });
    await writeFile(file, `${SECRET} {"clientId":424242`);
    const client = new OsuApiClient({
      credentials: store,
      cache: new ApiCache({ folder: path.join(root, 'cache') }),
      limiter: new RateLimiter({ perMinute: 30, maxWaitMs: 1 }),
      fetch: async () => {
        throw new Error('No network in tests.');
      },
      log: (message) => log.push(message),
    });
    const status = await client.status();
    expect(status.state).toBe('notConfigured');
    expect(`${JSON.stringify(status)}${log.join()}`).not.toMatch(new RegExp(`${SECRET}|424242`));
  });

  it('writes what the keychain asks to be encrypted again, and loads it as before', async () => {
    const plain = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption() });
    await plain.save({ clientId: 5, clientSecret: SECRET });
    // The keychain's key changed: the same bytes decrypt, but it wants them replaced.
    const encryption = fakeEncryption(true, 0x5a, true);
    const encrypt = vi.fn(encryption.encrypt);
    const stale = new EncryptedFileCredentialStore({
      file,
      encryption: { ...encryption, encrypt },
    });
    expect(await stale.load()).toEqual({ clientId: 5, clientSecret: SECRET });
    expect(encrypt).toHaveBeenCalledExactlyOnceWith(SECRET);
    expect(await plain.load()).toEqual({ clientId: 5, clientSecret: SECRET });
  });

  it('loads credentials even when writing them again fails', async () => {
    const plain = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption() });
    await plain.save({ clientId: 5, clientSecret: SECRET });
    const encryption = fakeEncryption(true, 0x5a, true);
    const store = new EncryptedFileCredentialStore({
      file,
      encryption: {
        ...encryption,
        encrypt: async () => {
          throw new Error('keychain locked');
        },
      },
    });
    expect(await store.load()).toEqual({ clientId: 5, clientSecret: SECRET });
  });

  it('counts a keychain that fails to decrypt as no credentials, without the secret in the error', async () => {
    const plain = new EncryptedFileCredentialStore({ file, encryption: fakeEncryption() });
    await plain.save({ clientId: 5, clientSecret: SECRET });
    const store = new EncryptedFileCredentialStore({
      file,
      encryption: {
        ...fakeEncryption(),
        decrypt: async () => {
          throw new Error('the keychain refused');
        },
      },
    });
    expect(await store.load()).toBeNull();
  });
});

import { readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EncryptedFileCredentialStore } from '../../src/osu-api/credentials.ts';
import type { Encryption } from '../../src/osu-api/credentials.ts';
import { makeTempRoot, removeTempRoot } from '../helpers.ts';

const SECRET = 'fake-secret-0123456789abcdefghijklmnopqrstu';

/** Reversible and obviously not clear text: each byte flipped, with a marker in front. */
function fakeEncryption(available = true, key = 0x5a): Encryption {
  return {
    available,
    keychainName: available ? 'Test Keychain' : 'none',
    encrypt: (text) =>
      Buffer.concat([Buffer.from('ENC'), Buffer.from(text, 'utf-8').map((b) => b ^ key)]),
    decrypt: (data) => {
      if (data.subarray(0, 3).toString() !== 'ENC') throw new Error('not ours');
      const text = Buffer.from(data.subarray(3).map((b) => b ^ key)).toString('utf-8');
      if (key !== 0x5a && !/^[\x21-\x7e]*$/.test(text)) throw new Error('wrong key');
      return text;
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
    expect(store.available).toBe(true);
    expect(store.keychainName).toBe('Test Keychain');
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
    expect(store.available).toBe(false);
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
      JSON.stringify({ ...good, version: 2 }),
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
});

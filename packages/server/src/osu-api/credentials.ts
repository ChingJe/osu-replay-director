/**
 * Where the osu! API's client id and secret are kept. The secret must never be written in clear
 * text: the desktop shell encrypts it with the system's keychain (Electron's `safeStorage`:
 * DPAPI on Windows, the Keychain on macOS, the Secret Service or KWallet on Linux) and this
 * module stores only what comes out of that. Without a keychain (`safeStorage` reports only its
 * `basic_text` fallback on Linux), nothing is stored and the API cannot be set up.
 */

import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { OsuApiCredentials } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { isRecord } from '../fs/json-guards.ts';

/** Stored credentials; `load` resolves null when there are none (or they cannot be decrypted). */
export interface CredentialStore {
  /** Whether a keychain is available; when false, `save` rejects with KEYCHAIN_UNAVAILABLE. */
  readonly available: boolean;
  /** Where the secret is kept, for the settings (`OsuApiStatus.keychain`). */
  readonly keychainName: string;
  load(): Promise<OsuApiCredentials | null>;
  /** Replaces any stored credentials; written atomically. */
  save(credentials: OsuApiCredentials): Promise<void>;
  /** Forgets them (nothing happens when none are stored). */
  clear(): Promise<void>;
}

/** What the keychain offers: Electron's `safeStorage`, or a fake in tests. */
export interface Encryption {
  readonly available: boolean;
  readonly keychainName: string;
  encrypt(text: string): Buffer;
  /** Throws when `data` cannot be decrypted (another user, another machine, a reset keychain). */
  decrypt(data: Buffer): string;
}

/**
 * A {@link CredentialStore} in one file (`file`, absolute, in the application's own settings
 * folder): JSON `{ version: 1, clientId, secret }` where `secret` is the base64 of
 * `encryption.encrypt(clientSecret)`. A file that cannot be read or decrypted counts as no
 * credentials (and is left for `save` or `clear` to replace).
 */
export class EncryptedFileCredentialStore implements CredentialStore {
  readonly available: boolean;
  readonly keychainName: string;
  private readonly file: string;
  private readonly encryption: Encryption;

  constructor(options: { file: string; encryption: Encryption }) {
    this.file = options.file;
    this.encryption = options.encryption;
    this.available = options.encryption.available;
    this.keychainName = options.encryption.keychainName;
  }

  async load(): Promise<OsuApiCredentials | null> {
    if (!this.available) return null;
    try {
      const parsed: unknown = JSON.parse(await readFile(this.file, 'utf-8'));
      if (!isRecord(parsed) || parsed.version !== FILE_VERSION) return null;
      const { clientId, secret } = parsed;
      if (!Number.isSafeInteger(clientId) || (clientId as number) < 1) return null;
      if (typeof secret !== 'string' || secret.length === 0) return null;
      const clientSecret = this.encryption.decrypt(Buffer.from(secret, 'base64'));
      if (clientSecret.length === 0) return null;
      return { clientId: clientId as number, clientSecret };
    } catch {
      // Missing, damaged, or encrypted by another user, machine or keychain.
      return null;
    }
  }

  async save(credentials: OsuApiCredentials): Promise<void> {
    if (!this.available) {
      throw new OrdError(
        'KEYCHAIN_UNAVAILABLE',
        'This system offers no keychain to keep the osu! API secret in.',
      );
    }
    const secret = this.encryption.encrypt(credentials.clientSecret).toString('base64');
    await mkdir(path.dirname(this.file), { recursive: true });
    // Readable by the user only (on POSIX systems): the secret is encrypted, but it is still
    // nothing for other accounts on the machine to copy.
    await writeFileAtomic(
      this.file,
      JSON.stringify({ version: FILE_VERSION, clientId: credentials.clientId, secret }),
      { mode: 0o600 },
    );
  }

  async clear(): Promise<void> {
    await rm(this.file, { force: true });
  }
}

/** The version of the credentials file. */
const FILE_VERSION = 1;

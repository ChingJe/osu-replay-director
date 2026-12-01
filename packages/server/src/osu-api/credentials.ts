/**
 * Where the osu! API's client id and secret are kept. The secret must never be written in clear
 * text: the desktop shell encrypts it with the system's keychain (Electron's `safeStorage`:
 * DPAPI on Windows, the Secret Service or KWallet on Linux) and this
 * module stores only what comes out of that. Without a keychain (`safeStorage` reports only its
 * `basic_text` fallback on Linux), nothing is stored and the API cannot be set up.
 */

import { mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { OsuApiCredentials } from '@ord/core';
import { writeFileAtomic } from '../fs/atomic-write.ts';
import { OrdError } from '../errors.ts';
import { isRecord } from '../fs/json-guards.ts';

/** What the system's keychain is, as far as the application can tell. */
export interface KeychainInfo {
  /** Whether a secret can be kept in it; when false, `save` rejects with KEYCHAIN_UNAVAILABLE. */
  readonly available: boolean;
  /** Where the secret is kept, for the settings (`OsuApiStatus.keychain`). */
  readonly name: string;
}

/** Stored credentials; `load` resolves null when there are none (or they cannot be decrypted). */
export interface CredentialStore {
  /** The keychain the secret is kept in; asking it may take a moment the first time. */
  keychain(): Promise<KeychainInfo>;
  load(): Promise<OsuApiCredentials | null>;
  /** Replaces any stored credentials; written atomically. */
  save(credentials: OsuApiCredentials): Promise<void>;
  /** Forgets them (nothing happens when none are stored). */
  clear(): Promise<void>;
}

/** A decrypted text. */
export interface Decrypted {
  readonly text: string;
  /** The keychain asks for the text to be encrypted again (its key was replaced). */
  readonly reEncrypt: boolean;
}

/**
 * What the keychain offers: Electron's `safeStorage` (its asynchronous methods, which also
 * decrypt what the synchronous ones encrypted), or a fake in tests.
 */
export interface Encryption {
  /** What the keychain is; never rejects (a keychain that cannot be asked is not available). */
  keychain(): Promise<KeychainInfo>;
  encrypt(text: string): Promise<Buffer>;
  /** Rejects when `data` cannot be decrypted (another user, another machine, a reset keychain). */
  decrypt(data: Buffer): Promise<Decrypted>;
}

/**
 * A {@link CredentialStore} in one file (`file`, absolute, in the application's own settings
 * folder): JSON `{ version: 1, clientId, secret }` where `secret` is the base64 of
 * `encryption.encrypt(clientSecret)`. A file that cannot be read or decrypted counts as no
 * credentials (and is left for `save` or `clear` to replace).
 */
export class EncryptedFileCredentialStore implements CredentialStore {
  private readonly file: string;
  private readonly encryption: Encryption;

  constructor(options: { file: string; encryption: Encryption }) {
    this.file = options.file;
    this.encryption = options.encryption;
  }

  keychain(): Promise<KeychainInfo> {
    return this.encryption.keychain();
  }

  async load(): Promise<OsuApiCredentials | null> {
    try {
      if (!(await this.encryption.keychain()).available) return null;
      const parsed: unknown = JSON.parse(await readFile(this.file, 'utf-8'));
      if (!isRecord(parsed) || parsed.version !== FILE_VERSION) return null;
      const { clientId, secret } = parsed;
      if (!Number.isSafeInteger(clientId) || (clientId as number) < 1) return null;
      if (typeof secret !== 'string' || secret.length === 0) return null;
      const { text: clientSecret, reEncrypt } = await this.encryption.decrypt(
        Buffer.from(secret, 'base64'),
      );
      if (clientSecret.length === 0) return null;
      const credentials = { clientId: clientId as number, clientSecret };
      // Best effort: the file as it is still decrypts, so a failure here costs nothing.
      if (reEncrypt) await this.save(credentials).catch(() => {});
      return credentials;
    } catch {
      // Missing, damaged, or encrypted by another user, machine or keychain.
      return null;
    }
  }

  async save(credentials: OsuApiCredentials): Promise<void> {
    if (!(await this.encryption.keychain()).available) {
      throw new OrdError(
        'KEYCHAIN_UNAVAILABLE',
        'This system offers no keychain to keep the osu! API secret in.',
      );
    }
    const secret = (await this.encryption.encrypt(credentials.clientSecret)).toString('base64');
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

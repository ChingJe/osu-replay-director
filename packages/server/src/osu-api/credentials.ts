/**
 * Where the osu! API's client id and secret are kept. The secret must never be written in clear
 * text: the desktop shell encrypts it with the system's keychain (Electron's `safeStorage`:
 * DPAPI on Windows, the Keychain on macOS, the Secret Service or KWallet on Linux) and this
 * module stores only what comes out of that. Without a keychain (`safeStorage` reports only its
 * `basic_text` fallback on Linux), nothing is stored and the API cannot be set up.
 */

import type { OsuApiCredentials } from '@ord/core';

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

  load(): Promise<OsuApiCredentials | null> {
    void this.file;
    void this.encryption;
    return Promise.reject(new Error('not implemented'));
  }

  save(credentials: OsuApiCredentials): Promise<void> {
    void credentials;
    return Promise.reject(new Error('not implemented'));
  }

  clear(): Promise<void> {
    return Promise.reject(new Error('not implemented'));
  }
}

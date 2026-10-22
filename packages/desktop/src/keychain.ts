/**
 * The keychain for the osu! API secret: Electron's `safeStorage` as the server's `Encryption`.
 * On Linux, `safeStorage` falls back to a hard-coded key (`basic_text`) when no secret store
 * (GNOME Keyring, KWallet) is running; that is not a keychain, so it counts as unavailable and
 * the API cannot be set up there.
 */
import type { Encryption } from '@ord/server';

/** The parts of Electron's `safeStorage` used (a fake in tests). */
export interface SafeStorageLike {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
  /** Linux only: `basic_text`, `gnome_libsecret`, `kwallet`, `kwallet5`, `kwallet6`, `unknown`. */
  getSelectedStorageBackend?(): string;
}

/**
 * `safeStorage` as an `Encryption`, named for the settings: "Windows Credential Manager" (DPAPI),
 * "macOS Keychain", "GNOME Keyring" or "KWallet"; unavailable when encryption is not available
 * or the Linux backend is `basic_text` or `unknown`. Call after the app is ready.
 */
export function keychainEncryption(
  storage: SafeStorageLike,
  platform: NodeJS.Platform,
): Encryption {
  void storage;
  void platform;
  throw new Error('not implemented');
}

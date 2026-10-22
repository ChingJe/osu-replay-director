/**
 * The keychain for the osu! API secret: Electron's `safeStorage` as the server's `Encryption`.
 * On Linux, `safeStorage` falls back to a hard-coded key (`basic_text`) when no secret store
 * (GNOME Keyring, KWallet) is running; that is not a keychain, so it counts as unavailable and
 * the API cannot be set up there.
 */
import { OrdError } from '@ord/server';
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
  const encryptionAvailable = storage.isEncryptionAvailable();
  // Asked only after `isEncryptionAvailable`, which is what makes Electron pick the backend.
  const backend =
    platform === 'linux' ? (storage.getSelectedStorageBackend?.() ?? 'unknown') : null;
  const keychainName = keychainNameOf(platform, backend);
  const available = encryptionAvailable && keychainName !== null;
  return {
    available,
    keychainName: keychainName ?? NO_KEYCHAIN,
    encrypt: (text) => {
      if (!available) throw unavailable();
      return storage.encryptString(text);
    },
    decrypt: (data) => {
      if (!available) throw unavailable();
      return storage.decryptString(data);
    },
  };
}

/** What the settings show when there is no keychain. */
const NO_KEYCHAIN = 'No keychain';

/** The keychain's name for the settings; null when what `safeStorage` uses is not one. */
function keychainNameOf(platform: NodeJS.Platform, backend: string | null): string | null {
  if (platform === 'win32') return 'Windows Credential Manager';
  if (platform === 'darwin') return 'macOS Keychain';
  if (platform !== 'linux') return 'System keychain';
  if (backend === 'gnome_libsecret') return 'GNOME Keyring';
  if (backend !== null && /^kwallet[0-9]*$/.test(backend)) return 'KWallet';
  // `basic_text` encrypts with a key built into Chromium; `unknown` means nothing was chosen.
  return null;
}

function unavailable(): OrdError {
  return new OrdError(
    'KEYCHAIN_UNAVAILABLE',
    'This system offers no keychain to keep the osu! API secret in.',
  );
}

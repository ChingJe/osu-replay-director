/**
 * The keychain for the osu! API secret: Electron's `safeStorage` as the server's `Encryption`.
 * On Linux, `safeStorage` falls back to a hard-coded key (`basic_text`) when no secret store
 * (GNOME Keyring, KWallet) is running; that is not a keychain, so it counts as unavailable and
 * the API cannot be set up there.
 */
import { OrdError } from '@ord/server';
import type { Decrypted, Encryption, KeychainInfo } from '@ord/server';

/**
 * The parts of Electron's `safeStorage` used (a fake in tests): the asynchronous methods, which
 * also decrypt what the synchronous ones encrypted, so credentials saved by an earlier version
 * still load.
 */
export interface SafeStorageLike {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(data: Buffer): Promise<{ shouldReEncrypt: boolean; result: string }>;
  /** Linux only: `basic_text`, `gnome_libsecret`, `kwallet`, `kwallet5`, `kwallet6`, `unknown`. */
  getSelectedStorageBackend?(): string;
}

/**
 * `safeStorage` as an `Encryption`, named for the settings: "Windows data protection (DPAPI)",
 * "GNOME Keyring" or "KWallet"; unavailable when encryption is not available
 * or the Linux backend is `basic_text` or `unknown`. Nothing is asked of `safeStorage` until the
 * first call, which must come after the app is ready.
 */
export function keychainEncryption(
  storage: SafeStorageLike,
  platform: NodeJS.Platform,
): Encryption {
  let asked: Promise<KeychainInfo> | null = null;
  const keychain = (): Promise<KeychainInfo> => {
    asked ??= askKeychain(storage, platform);
    return asked;
  };
  const ready = async (): Promise<void> => {
    if (!(await keychain()).available) throw unavailable();
  };
  return {
    keychain,
    encrypt: async (text) => {
      await ready();
      return storage.encryptStringAsync(text);
    },
    decrypt: async (data): Promise<Decrypted> => {
      await ready();
      const { result, shouldReEncrypt } = await storage.decryptStringAsync(data);
      return { text: result, reEncrypt: shouldReEncrypt };
    },
  };
}

/** What the system's keychain is; one that cannot be asked is not available. */
async function askKeychain(
  storage: SafeStorageLike,
  platform: NodeJS.Platform,
): Promise<KeychainInfo> {
  try {
    const encryptionAvailable = await storage.isAsyncEncryptionAvailable();
    // Asked only after `isAsyncEncryptionAvailable`, which is what makes Electron pick the backend.
    const backend =
      platform === 'linux' ? (storage.getSelectedStorageBackend?.() ?? 'unknown') : null;
    const name = keychainNameOf(platform, backend);
    return { available: encryptionAvailable && name !== null, name: name ?? NO_KEYCHAIN };
  } catch {
    // A keychain that cannot be asked counts as none: the secret is then not kept at all.
    return { available: false, name: NO_KEYCHAIN };
  }
}

/** What the settings show when there is no keychain. */
const NO_KEYCHAIN = 'No keychain';

/** The keychain's name for the settings; null when what `safeStorage` uses is not one. */
function keychainNameOf(platform: NodeJS.Platform, backend: string | null): string | null {
  if (platform === 'win32') return 'Windows data protection (DPAPI)';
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

/**
 * The keychain for the osu! API secret: Electron's `safeStorage` as the server's `Encryption`.
 * On Linux, `safeStorage` uses the `basic_text` backend when the desktop environment is not
 * recognised; that is not a keychain, so it counts as unavailable and the API cannot be set up
 * there.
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
 * "GNOME Keyring" or "KWallet" ("System keychain" for any other backend); unavailable when
 * encryption is not available or the Linux backend is `basic_text`. Nothing is asked of `safeStorage` until the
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
    const backend =
      platform === 'linux' ? (storage.getSelectedStorageBackend?.() ?? 'unknown') : null;
    // Only `basic_text` is known not to be a keychain: Electron's documentation says it is what
    // is used when no password manager is recognised (a key built into Chromium protects the
    // data). Any other answer, `unknown` included, leaves the decision to whether encryption is
    // available, and is named generically.
    if (backend === 'basic_text') return { available: false, name: NO_KEYCHAIN };
    return { available: encryptionAvailable, name: keychainNameOf(platform, backend) };
  } catch {
    // A keychain that cannot be asked counts as none: the secret is then not kept at all.
    return { available: false, name: NO_KEYCHAIN };
  }
}

/** What the settings show when there is no keychain. */
const NO_KEYCHAIN = 'No keychain';

/** What the settings show for a keychain that is not named. */
const GENERIC_KEYCHAIN = 'System keychain';

/** The keychain's name for the settings. */
function keychainNameOf(platform: NodeJS.Platform, backend: string | null): string {
  if (platform === 'win32') return 'Windows data protection (DPAPI)';
  if (backend === 'gnome_libsecret') return 'GNOME Keyring';
  if (backend !== null && /^kwallet[0-9]*$/.test(backend)) return 'KWallet';
  return GENERIC_KEYCHAIN;
}

function unavailable(): OrdError {
  return new OrdError(
    'KEYCHAIN_UNAVAILABLE',
    'This system offers no keychain to keep the osu! API secret in.',
  );
}

/**
 * An `Encryption` that makes the real one (`create`) on first use, so that nothing asks the
 * system before the osu! API first needs the keychain.
 */
export function lazyEncryption(create: () => Encryption): Encryption {
  let made: Encryption | null = null;
  const real = (): Encryption => (made ??= create());
  return {
    keychain: () => real().keychain(),
    encrypt: (text) => real().encrypt(text),
    decrypt: (data) => real().decrypt(data),
  };
}

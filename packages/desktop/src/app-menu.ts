/**
 * The application menu and the window keys that the menu would otherwise give.
 *
 * Windows and Linux get no menu bar: the app has its own controls, and Electron's default
 * File/Edit/View/Window menu only took room. macOS keeps a minimal menu, because there the
 * menu is what makes the editing shortcuts (Cmd+C, Cmd+V, ...) and Cmd+Q work.
 *
 * Without the default menu its accelerators are gone too, so the window's own keys are handled
 * from `before-input-event` ({@link windowKeyAction}): F11 toggles full screen in every build;
 * the developer tools and reloading the page are kept for development builds only.
 */
import type { MenuItemConstructorOptions } from 'electron';

/** The Windows application user model id; matches `productName` in package.json. */
export const APP_USER_MODEL_ID = 'osu-replay-director';

/** The menu template for `platform`, or null for no application menu at all. */
export function applicationMenuTemplate(
  platform: NodeJS.Platform,
): MenuItemConstructorOptions[] | null {
  if (platform !== 'darwin') return null;
  return [
    { role: 'appMenu' },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
  ];
}

/** The fields of Electron's `Input` that the window keys depend on. */
export interface KeyInput {
  readonly type: string;
  readonly key: string;
  /** The physical key (`KeyI`); Option on macOS changes `key` but not this. */
  readonly code: string;
  readonly control: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}

export type WindowKeyAction = 'toggleFullScreen' | 'toggleDevTools' | 'reload';

/**
 * What a key press does to the window itself, or null when it is the page's. `dev` is true in
 * development builds, which alone open the developer tools (F12, Ctrl+Shift+I, or Cmd+Alt+I on
 * macOS) and reload the page (Ctrl+R or Cmd+R, with or without Shift).
 */
export function windowKeyAction(
  input: KeyInput,
  platform: NodeJS.Platform,
  dev: boolean,
): WindowKeyAction | null {
  if (input.type !== 'keyDown') return null;
  const plain = !input.control && !input.meta && !input.alt && !input.shift;
  if (input.key === 'F11' && plain) return 'toggleFullScreen';
  if (!dev) return null;
  const mac = platform === 'darwin';
  const command = mac ? input.meta && !input.control : input.control && !input.meta;
  if (input.key === 'F12' && plain) return 'toggleDevTools';
  if (
    input.code === 'KeyI' &&
    command &&
    (mac ? input.alt && !input.shift : input.shift && !input.alt)
  ) {
    return 'toggleDevTools';
  }
  if (input.code === 'KeyR' && command && !input.alt) return 'reload';
  return null;
}

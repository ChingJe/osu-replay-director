/**
 * The application menu and the window keys that the menu would otherwise give.
 *
 * Windows and Linux get no menu bar: the app has its own controls, and Electron's default
 * File/Edit/View/Window menu only took room. macOS keeps a minimal menu, because there the
 * menu is what makes the editing shortcuts (Cmd+C, Cmd+V, ...) and Cmd+Q work.
 *
 * Without the default menu its accelerators are gone too, so Electron's usual keys (reload, close,
 * zoom, the developer tools, the menu bar on Alt) do nothing and every chord goes to the page,
 * whose own shortcuts (Ctrl+Shift+I clears the In mark, Alt+arrows nudge a clip) need them. The
 * window's own keys are handled from `before-input-event` ({@link windowKeyAction}): F11 toggles
 * full screen, and F12 the developer tools when they are on (see devtools.ts).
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
  readonly control: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}

export type WindowKeyAction = 'toggleFullScreen' | 'toggleDevTools';

/**
 * What a key press does to the window itself, or null when it is the page's. F11 toggles full
 * screen; F12 toggles the developer tools when `devTools` is true (see devtools.ts). Nothing else
 * is the window's: the chords of the page's shortcuts, including Ctrl+Shift+I, are never taken.
 */
export function windowKeyAction(input: KeyInput, devTools: boolean): WindowKeyAction | null {
  if (input.type !== 'keyDown') return null;
  const plain = !input.control && !input.meta && !input.alt && !input.shift;
  if (!plain) return null;
  if (input.key === 'F11') return 'toggleFullScreen';
  if (input.key === 'F12' && devTools) return 'toggleDevTools';
  return null;
}

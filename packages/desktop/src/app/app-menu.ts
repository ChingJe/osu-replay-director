// With no application menu, Electron's default accelerators are gone and every chord reaches the
// page (Ctrl+Shift+I clears the In mark); only F11 and F12 are the window's.

/** The Windows application user model id; matches `productName` in package.json. */
export const APP_USER_MODEL_ID = 'osu-replay-director';

export interface KeyInput {
  readonly type: string;
  readonly key: string;
  readonly control: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
  readonly alt: boolean;
}

export type WindowKeyAction = 'toggleFullScreen' | 'toggleDevTools';

export function windowKeyAction(input: KeyInput, devTools: boolean): WindowKeyAction | null {
  if (input.type !== 'keyDown') return null;
  const plain = !input.control && !input.meta && !input.alt && !input.shift;
  if (!plain) return null;
  if (input.key === 'F11') return 'toggleFullScreen';
  if (input.key === 'F12' && devTools) return 'toggleDevTools';
  return null;
}

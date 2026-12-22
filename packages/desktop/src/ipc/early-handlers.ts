/**
 * What needs none of the services, set up before the window is made: the `ord://` files (the
 * page's own at once, the others as the services are ready), the permissions of the pages and the
 * IPC channels, whose calls wait for the dispatcher (see startup-dispatch.ts).
 */
import { ipcMain, protocol, session } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { createEarlyProtocolHandler } from '../app/early-protocol.ts';
import type { EarlyProtocolOptions } from '../app/early-protocol.ts';
import { isAppUrl } from '../app/app-url.ts';
import { DROP_CHANNEL, INVOKE_CHANNEL } from '../shared.ts';
import {
  channelAllowed,
  dropAllowed,
  permissionAllowed,
  senderWindow,
} from '../windows/window-access.ts';
import type { AppWindowsLike } from '../windows/window-access.ts';
import type { Dispatch } from './dispatcher.ts';

export interface EarlyHandlers {
  /** The dev server of a development run; null otherwise. */
  devServer: URL | null;
  /** The `ord://` handler's inputs (see `createEarlyProtocolHandler`). */
  files: EarlyProtocolOptions;
  /** The dispatcher as it waits for the services. */
  dispatch: Dispatch;
  /** The app's windows now (they come and go while the application runs). */
  windows(): AppWindowsLike;
}

export function installEarlyHandlers(options: EarlyHandlers): void {
  const { devServer, windows } = options;
  protocol.handle('ord', createEarlyProtocolHandler(options.files));

  // Only the main window's own page may write text to the clipboard (its Copy buttons); every
  // other permission is refused (see `permissionAllowed`).
  const appUrl = (url: string): boolean => isAppUrl(url, devServer);
  const mainContents = (): unknown => windows().main?.webContents;
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
    callback(
      permissionAllowed(
        { contents, permission, url: details.requestingUrl, isMainFrame: details.isMainFrame },
        mainContents(),
        appUrl,
      ),
    ),
  );
  session.defaultSession.setPermissionCheckHandler(
    (contents, permission, requestingOrigin, details) =>
      permissionAllowed(
        {
          contents,
          permission,
          url: details.requestingUrl ?? requestingOrigin,
          isMainFrame: details.isMainFrame,
        },
        mainContents(),
        appUrl,
      ),
  );

  const handleFrom =
    (allowed: typeof channelAllowed) =>
    (event: IpcMainInvokeEvent, channel: unknown, request: unknown) => {
      const from = senderWindow(event, windows(), appUrl);
      if (!allowed(from, channel, request)) {
        return { ok: false, error: { code: 'INVALID_CALL', message: 'Untrusted sender.' } };
      }
      return options.dispatch(channel, request);
    };
  ipcMain.handle(INVOKE_CHANNEL, handleFrom(channelAllowed));
  // Only the preload calls this one, with the paths of dropped files it read itself.
  ipcMain.handle(DROP_CHANNEL, handleFrom(dropAllowed));
}

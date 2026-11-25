// Runs in the sandboxed preload context and exposes `window.ord` to the page.
// Only the narrow OrdBridge API crosses the context bridge; the page never
// gets direct access to ipcRenderer or any Node/Electron module.
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { createBridge } from './bridge.ts';

contextBridge.exposeInMainWorld(
  'ord',
  createBridge(ipcRenderer, (file) => webUtils.getPathForFile(file as File), {
    create() {
      const { port1, port2 } = new MessageChannel();
      return { main: port1, page: port2 };
    },
    // A port reaches the page's own scripts only as a transferred port of a message.
    toPage: (token, port) => window.postMessage(token, '*', [port]),
  }),
);

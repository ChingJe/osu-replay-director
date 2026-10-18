// Runs in the sandboxed preload context and exposes `window.ord` to the page.
// Only the narrow OrdBridge API crosses the context bridge; the page never
// gets direct access to ipcRenderer or any Node/Electron module.
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { OrdBridge } from '@ord/core';
import { INVOKE_CHANNEL } from './shared.ts';

const bridge: OrdBridge = {
  invoke: (channel, request) => ipcRenderer.invoke(INVOKE_CHANNEL, channel, request),
  pathForFile: (file) => webUtils.getPathForFile(file as File),
};

contextBridge.exposeInMainWorld('ord', bridge);

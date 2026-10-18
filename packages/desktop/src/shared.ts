/** The single Electron IPC channel that carries every `window.ord.invoke` call. */
export const INVOKE_CHANNEL = 'ord:invoke';

/** The Electron IPC channel that carries every event the main process sends to the page. */
export const EVENT_CHANNEL = 'ord:event';

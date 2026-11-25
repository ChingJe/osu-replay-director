/** The single Electron IPC channel that carries every `window.ord.invoke` call. */
export const INVOKE_CHANNEL = 'ord:invoke';

/** The Electron IPC channel that carries every event the main process sends to the page. */
export const EVENT_CHANNEL = 'ord:event';

/**
 * The Electron IPC channel that carries the calls only the preload makes: the channels that
 * take the paths of dropped files (`DROP_CHANNELS` in `@ord/core`), with the paths it read.
 */
export const DROP_CHANNEL = 'ord:drop';

/**
 * The Electron IPC channel over which the preload hands the main process one end of a message
 * channel for the render window's raw frames (see `attachFrameChannel`).
 */
export const FRAME_PORT_CHANNEL = 'ord:frame-port';

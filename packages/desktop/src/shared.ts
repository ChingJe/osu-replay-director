export const INVOKE_CHANNEL = 'ord:invoke';

export const EVENT_CHANNEL = 'ord:event';

/**
 * The Electron IPC channel that carries the calls only the preload makes: the channels that
 * take the paths of dropped files (`DROP_CHANNELS` in `@ord/core`), with the paths it read.
 */
export const DROP_CHANNEL = 'ord:drop';

export const FRAME_PORT_CHANNEL = 'ord:frame-port';

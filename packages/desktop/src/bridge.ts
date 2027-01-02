// The page only ever sees the functions of `window.ord`: never `ipcRenderer` itself, and never
// Electron's event objects, which would give it a way to send arbitrary IPC messages.
import { DROP_CHANNELS, isIpcEventName } from '@ord/core/bridge';
import type {
  ApiErrorCode,
  DomFile,
  IpcEventName,
  IpcEvents,
  IpcResult,
  OrdBridge,
} from '@ord/core';
import { DROP_CHANNEL, EVENT_CHANNEL, FRAME_PORT_CHANNEL, INVOKE_CHANNEL } from './shared.ts';

type IpcListener = (event: unknown, ...args: unknown[]) => void;

export interface RendererIpc {
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  postMessage(channel: string, message: unknown, transfer: MessagePort[]): void;
  on(channel: string, listener: IpcListener): unknown;
  removeListener(channel: string, listener: IpcListener): unknown;
}

export interface FramePorts {
  create(): { main: MessagePort; page: MessagePort };
  toPage(token: string, port: MessagePort): void;
}

const MAX_TOKEN_LENGTH = 100;

const DROP_ONLY: ReadonlySet<unknown> = new Set(DROP_CHANNELS);

const CHANGES_SERVICES: ReadonlySet<unknown> = new Set(['practice.start', 'practice.leave']);

/**
 * From the call that starts or leaves a practice on, other services answer: what the page calls
 * after it waits, and goes with the page that loads anew, or is sent when the call was refused.
 * The window's own calls are the same for both.
 */
function holdingCalls(ipc: RendererIpc): RendererIpc['invoke'] {
  let changing: Promise<void> | null = null;
  const send: RendererIpc['invoke'] = (by, channel, request) => {
    if (changing !== null && !String(channel).startsWith('window.')) {
      return changing.then(() => send(by, channel, request));
    }
    const answer = ipc.invoke(by, channel, request);
    if (CHANGES_SERVICES.has(channel)) {
      changing = new Promise((resolve) => {
        const release = (): void => {
          changing = null;
          resolve();
        };
        answer.then((result) => {
          if (!(result as IpcResult<unknown>).ok) release();
        }, release);
      });
    }
    return answer;
  };
  return send;
}

function refused(code: ApiErrorCode, message: string): Promise<IpcResult<never>> {
  return Promise.resolve({ ok: false, error: { code, message } });
}

const notALocalFile = (): Promise<IpcResult<never>> =>
  refused('BAD_REQUEST', 'That file is not on this computer. Save it first, then drop it.');

/**
 * Builds the bridge. `pathForFile` is Electron's `webUtils.getPathForFile`: the path of a `File`
 * from the file system, an empty string for any other (it throws for what is not a `File`).
 */
export function createBridge(
  ipc: RendererIpc,
  pathForFile: (file: DomFile) => string,
  ports: FramePorts,
): OrdBridge {
  const send = holdingCalls(ipc);
  const pathOf = (file: DomFile): string => {
    try {
      return pathForFile(file);
    } catch {
      return '';
    }
  };
  return {
    invoke: (channel, request) =>
      // Paths of dropped files come only from the `drop…` functions below.
      DROP_ONLY.has(channel)
        ? refused('INVALID_CALL', `${channel} is only called for dropped files.`)
        : (send(INVOKE_CHANNEL, channel, request) as ReturnType<OrdBridge['invoke']>),
    dropFiles(files) {
      if (!Array.isArray(files))
        return refused('INVALID_CALL', 'The dropped files must be a list.');
      const paths = files.map(pathOf).filter((path) => path !== '');
      if (paths.length === 0) return Promise.resolve({ ok: true, value: [] });
      return send(DROP_CHANNEL, 'library.dropFiles', { paths }) as ReturnType<
        OrdBridge['dropFiles']
      >;
    },
    dropMediaFiles(files, prefs) {
      if (!Array.isArray(files))
        return refused('INVALID_CALL', 'The dropped files must be a list.');
      const paths = files.map(pathOf).filter((path) => path !== '');
      if (paths.length === 0) return Promise.resolve({ ok: true, value: [] });
      return send(DROP_CHANNEL, 'media.dropFiles', { paths, prefs }) as ReturnType<
        OrdBridge['dropMediaFiles']
      >;
    },
    dropLayoutPresetFile(file) {
      const path = pathOf(file);
      if (path === '') return notALocalFile();
      return send(DROP_CHANNEL, 'layoutPresets.dropFile', { path }) as ReturnType<
        OrdBridge['dropLayoutPresetFile']
      >;
    },
    dropProjectFile(file) {
      const path = pathOf(file);
      if (path === '') return notALocalFile();
      return send(DROP_CHANNEL, 'projects.dropFile', { path }) as ReturnType<
        OrdBridge['dropProjectFile']
      >;
    },
    openFrameChannel(token) {
      if (typeof token !== 'string' || token === '' || token.length > MAX_TOKEN_LENGTH) {
        throw new TypeError('The token must be a short, non-empty string.');
      }
      const channel = ports.create();
      ipc.postMessage(FRAME_PORT_CHANNEL, null, [channel.main]);
      ports.toPage(token, channel.page);
    },
    on<E extends IpcEventName>(event: E, listener: (payload: IpcEvents[E]) => void): () => void {
      // The page is not trusted to pass what the types say.
      if (!isIpcEventName(event)) throw new TypeError('Unknown event.');
      if (typeof listener !== 'function') throw new TypeError('The listener must be a function.');
      const forward: IpcListener = (_event, name, payload) => {
        if (name !== event) return;
        // Electron calls the listeners of a channel in a row: one that throws
        // must not keep the event from the others.
        try {
          listener(payload as IpcEvents[E]);
        } catch (error) {
          console.error(`A listener of ${event} failed:`, error);
        }
      };
      ipc.on(EVENT_CHANNEL, forward);
      return () => {
        ipc.removeListener(EVENT_CHANNEL, forward);
      };
    },
  };
}

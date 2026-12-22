/** Puts what `QueueAttention` decides on the main window's taskbar button and the wake lock. */
import { EXPORT_NOTICES_SETTING, parseExportNotices } from '@ord/core';
import type { IpcEventName, IpcEvents } from '@ord/core';
import { QueueAttention } from '@ord/server';
import type { ExportQueue, QueueSignals, SettingsStore } from '@ord/server';

/** What is used of a `BrowserWindow`. */
export interface TaskbarWindow {
  isDestroyed(): boolean;
  isFocused(): boolean;
  on(event: 'focus' | 'blur', listener: () => void): unknown;
  /** Below 0 takes the bar away. A desktop without such a bar ignores the call. */
  setProgressBar(progress: number, options?: { mode: 'normal' | 'paused' | 'error' }): void;
  flashFrame(flash: boolean): void;
}

/** Electron's `powerSaveBlocker`. */
export interface WakeLock {
  start(type: 'prevent-app-suspension'): number;
  stop(id: number): unknown;
}

const NOTHING: QueueSignals = { taskbar: null, flashes: 0, keepAwake: false };

export class ExportSignals {
  readonly #wakeLock: WakeLock;
  readonly #attention = new QueueAttention(false);
  #window: TaskbarWindow | null = null;
  #lock: number | null = null;
  #shown = NOTHING;
  /** The settings and the queue are known; nothing is shown before. */
  #ready = false;

  constructor(wakeLock: WakeLock) {
    this.#wakeLock = wakeLock;
  }

  /** The command line has no window: it only keeps the computer awake. */
  setWindow(window: TaskbarWindow): void {
    this.#window = window;
    const follow = (front: boolean) => () => {
      this.#attention.setFront(front);
      this.#apply();
    };
    window.on('focus', follow(true));
    window.on('blur', follow(false));
    follow(window.isFocused())();
  }

  async begin(
    settings: Pick<SettingsStore, 'read' | 'onMachineChange'>,
    exports: Pick<ExportQueue, 'state'>,
  ): Promise<void> {
    settings.onMachineChange((machine) => {
      this.#attention.setNotices(parseExportNotices(machine[EXPORT_NOTICES_SETTING]));
      this.#apply();
    });
    const stored = await settings.read(true).catch(() => null);
    this.#attention.setNotices(parseExportNotices(stored?.machine?.[EXPORT_NOTICES_SETTING]));
    this.#attention.queueChanged(exports.state());
    this.#ready = true;
    this.#apply();
  }

  heard<E extends IpcEventName>(event: E, payload: IpcEvents[E]): void {
    if (event === 'export.changed') {
      this.#attention.queueChanged(payload as IpcEvents['export.changed']);
    } else if (event === 'export.progress') {
      const { id, progress } = payload as IpcEvents['export.progress'];
      this.#attention.progressed(id, progress);
    } else return;
    this.#apply();
  }

  #apply(): void {
    if (!this.#ready) return;
    const next = this.#attention.signals();
    const before = this.#shown;
    this.#shown = next;
    if (next.keepAwake && this.#lock === null) {
      this.#lock = this.#wakeLock.start('prevent-app-suspension');
    } else if (!next.keepAwake && this.#lock !== null) {
      this.#wakeLock.stop(this.#lock);
      this.#lock = null;
    }
    const window = this.#window;
    if (window === null || window.isDestroyed()) return;
    const { taskbar, flashes } = next;
    if (taskbar?.share !== before.taskbar?.share || taskbar?.mode !== before.taskbar?.mode) {
      if (taskbar === null) window.setProgressBar(-1);
      else window.setProgressBar(taskbar.share, { mode: taskbar.mode });
    }
    if (flashes > before.flashes) window.flashFrame(true);
    else if (flashes === 0 && before.flashes > 0) window.flashFrame(false);
  }
}

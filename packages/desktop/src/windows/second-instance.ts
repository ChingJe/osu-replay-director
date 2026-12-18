/**
 * What the running instance does when the user starts the application again: bring the main
 * window to the front, or remember the request when the window does not exist yet and do it as
 * soon as it does. Each case writes one line to the log, so that a launch that seemed to do
 * nothing shows what happened to it. The second process itself ends on its own (main.ts).
 */

/** The part of Electron's `BrowserWindow` the hand-over uses. */
export interface WindowToRaise {
  isDestroyed(): boolean;
  isVisible(): boolean;
  isMinimized(): boolean;
  show(): void;
  showInactive(): void;
  restore(): void;
  moveTop(): void;
  focus(): void;
}

export interface SecondInstanceOptions {
  /** The main window, or null when there is none (not made yet, or closed). */
  mainWindow: () => WindowToRaise | null;
  /**
   * Test runs on a desktop keep their windows out of the person's way: a hidden window is then
   * shown without the focus, and a window that is already shown is left where it is (it may be
   * placed off every screen on purpose, and raising it would take the focus).
   */
  background: boolean;
  /** Writes one line of the application's log. */
  log: (message: string) => void;
}

export interface SecondInstance {
  /** A second process was started with `argv`; call it from the `second-instance` event. */
  requested(argv: readonly string[]): void;
  /** The main window was made; shows it when a second process asked for it before. */
  windowCreated(): void;
}

export function createSecondInstance(options: SecondInstanceOptions): SecondInstance {
  const { mainWindow, background, log } = options;
  let pending = false;

  /** Brings `window` forward and says what had to be done. */
  function raise(window: WindowToRaise): string {
    const done: string[] = [];
    if (background) {
      if (!window.isVisible()) {
        window.showInactive();
        done.push('shown without the focus');
      }
      return done.length > 0 ? done.join(', ') : 'left as it is (windows stay in the background)';
    }
    if (window.isMinimized()) {
      window.restore();
      done.push('restored');
    }
    if (!window.isVisible()) {
      window.show();
      done.push('shown');
    }
    window.moveTop();
    window.focus();
    done.push('brought forward');
    return done.join(', ');
  }

  return {
    requested(argv) {
      if (argv.includes('--export')) {
        log('Second instance started with --export: nothing to show, it ends by itself');
        return;
      }
      const window = mainWindow();
      if (window === null || window.isDestroyed()) {
        pending = true;
        log('Second instance started: there is no window yet, it is shown once it exists');
        return;
      }
      log(`Second instance started: the window was ${raise(window)}`);
    },
    windowCreated() {
      if (!pending) return;
      pending = false;
      const window = mainWindow();
      if (window === null || window.isDestroyed()) return;
      log(`Window made after a second instance started: it was ${raise(window)}`);
    },
  };
}

/**
 * What the running instance does when the user starts the application again: bring the main
 * window to the front, remember the request when the window is still being made, or make the
 * application start again when this instance will never show a window (it is ending, or it is a
 * command-line run). Each case writes one line to the log, so that a launch that seemed to do
 * nothing shows what happened to it. The second process itself ends on its own (main.ts).
 */
import type { ScreenRect } from './background-windows.ts';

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
  getBounds(): ScreenRect;
  setPosition(x: number, y: number): void;
}

/** Why a missing main window is missing. */
export type NoWindowReason =
  /** The instance is starting: the window will be made. */
  | 'starting'
  /** The instance is quitting: its window is closed and no other will be made. */
  | 'ending'
  /** A command-line run, which never makes a window. */
  | 'command-line';

export interface SecondInstanceOptions {
  /** The main window, or null when there is none (not made yet, or closed). */
  mainWindow: () => WindowToRaise | null;
  /**
   * Why this instance will not show a window any more (it is quitting, or it is a command-line
   * run), or null when it will: asked first, so that a window that is about to go is not raised.
   */
  leavingBecause: () => Exclude<NoWindowReason, 'starting'> | null;
  /** Starts the application again once this instance has ended; called at most once. */
  restartWhenEnded: () => void;
  /** The screens, as bounds, and the primary one. */
  screens: () => { all: readonly ScreenRect[]; primary: ScreenRect };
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

/** Whether `window` overlaps `screen` at all. */
function overlaps(window: ScreenRect, screen: ScreenRect): boolean {
  return (
    window.x < screen.x + screen.width &&
    window.x + window.width > screen.x &&
    window.y < screen.y + screen.height &&
    window.y + window.height > screen.y
  );
}

/**
 * Where to put a window of `size` that is on no screen: its top-left corner so that it is
 * centred on `primary`, but never above or left of the screen's own corner.
 */
export function centredOn(primary: ScreenRect, size: ScreenRect): { x: number; y: number } {
  return {
    x: Math.round(primary.x + Math.max(0, (primary.width - size.width) / 2)),
    y: Math.round(primary.y + Math.max(0, (primary.height - size.height) / 2)),
  };
}

export function createSecondInstance(options: SecondInstanceOptions): SecondInstance {
  const { mainWindow, leavingBecause, restartWhenEnded, screens, background, log } = options;
  let pending = false;
  let restartAsked = false;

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
    const { all, primary } = screens();
    const bounds = window.getBounds();
    if (all.length > 0 && !all.some((screen) => overlaps(bounds, screen))) {
      const at = centredOn(primary, bounds);
      window.setPosition(at.x, at.y);
      done.push('moved onto the main screen');
    }
    window.moveTop();
    window.focus();
    done.push('brought forward');
    return done.join(', ');
  }

  function restartLine(reason: Exclude<NoWindowReason, 'starting'>): string {
    const why = reason === 'ending' ? 'this instance is ending' : 'this is a command-line run';
    if (restartAsked)
      return `Second instance started: ${why}; the application already restarts when it ends`;
    restartAsked = true;
    restartWhenEnded();
    return `Second instance started: ${why}, no window will be shown by it; the application starts again when it has ended`;
  }

  return {
    requested(argv) {
      if (argv.includes('--export')) {
        log('Second instance started with --export: nothing to show, it ends by itself');
        return;
      }
      const leaving = leavingBecause();
      if (leaving !== null) {
        log(restartLine(leaving));
        return;
      }
      const window = mainWindow();
      if (window !== null && !window.isDestroyed()) {
        log(`Second instance started: the window was ${raise(window)}`);
        return;
      }
      pending = true;
      log('Second instance started: there is no window yet, it is shown once it exists');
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

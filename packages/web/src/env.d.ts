import type { OrdBridge } from '@ord/core';

declare global {
  interface Window {
    /** Provided by the desktop app's preload script; missing in a plain browser. */
    ord?: OrdBridge;
  }
}

export {};

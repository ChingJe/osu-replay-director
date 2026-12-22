import { BUILTIN_LAYOUT_PRESETS, BUILTIN_STYLES } from '@ord/core';

/** Shorter idle times are left alone: they are the gaps between the frames of an animation. */
const LEAST_IDLE_MS = 20;

export interface IdleWindow {
  requestIdleCallback(callback: (deadline: Pick<IdleDeadline, 'timeRemaining'>) => void): number;
}

/**
 * Works out the built-in styles and layout presets while the page has nothing to do, a style at a
 * time: the Layouts tab reads them all when it opens. What is read before its turn is made then.
 */
export function prepareBuiltinPresets(win: IdleWindow): void {
  const pieces = [
    ...BUILTIN_STYLES.styles.map((style) => () => void style.options),
    ...BUILTIN_LAYOUT_PRESETS.map((preset) => () => void preset.parts),
  ];
  let next = 0;
  const work = (deadline: Pick<IdleDeadline, 'timeRemaining'>): void => {
    while (next < pieces.length && deadline.timeRemaining() >= LEAST_IDLE_MS) pieces[next++]!();
    if (next < pieces.length) win.requestIdleCallback(work);
  };
  win.requestIdleCallback(work);
}

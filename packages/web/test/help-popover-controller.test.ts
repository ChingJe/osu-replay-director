/** When a "?" popover opens and closes: hover and focus after a delay, click to pin, Esc, outside presses. */
import { beforeEach, describe, expect, it } from 'vitest';
import {
  HELP_CLOSE_DELAY_MS,
  HELP_OPEN_DELAY_MS,
  HelpPopoverController,
} from '../src/help/popover-controller.ts';

/** A clock the test moves by hand, and a log of what the controller asked the page to do. */
class Rig {
  now = 0;
  log: string[] = [];
  private timers = new Map<number, { at: number; callback: () => void }>();
  private nextTimer = 1;
  readonly controller = new HelpPopoverController<string>({
    setTimer: (callback, ms) => {
      const id = this.nextTimer++;
      this.timers.set(id, { at: this.now + ms, callback });
      return id;
    },
    clearTimer: (id) => void this.timers.delete(id),
    show: (anchor) => this.log.push(`show ${anchor}`),
    hide: (anchor) => this.log.push(`hide ${anchor}`),
  });

  /** Moves the clock on by `ms`, running the timers that fall due in order. */
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.timers.entries()]
        .filter(([, timer]) => timer.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (due === undefined) break;
      this.timers.delete(due[0]);
      this.now = due[1].at;
      due[1].callback();
    }
    this.now = end;
  }

  get timerCount(): number {
    return this.timers.size;
  }
}

let rig: Rig;
let help: HelpPopoverController<string>;

beforeEach(() => {
  rig = new Rig();
  help = rig.controller;
});

describe('hovering a "?"', () => {
  it('opens its popover after a short delay, not at once', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS - 1);
    expect(help.open).toBeNull();
    rig.advance(1);
    expect(help.open).toBe('a');
    expect(help.pinned).toBe(false);
    expect(rig.log).toEqual(['show a']);
  });

  it('opens nothing when the pointer passes over without staying', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS - 50);
    help.pointerLeave('a');
    rig.advance(1000);
    expect(rig.log).toEqual([]);
    expect(rig.timerCount).toBe(0);
  });

  it('closes after the pointer left, a little later', () => {
    help.pointerEnter('a', 'pen');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.pointerLeave('a');
    rig.advance(HELP_CLOSE_DELAY_MS - 1);
    expect(help.open).toBe('a');
    rig.advance(1);
    expect(help.open).toBeNull();
    expect(rig.log).toEqual(['show a', 'hide a']);
  });

  it('stays open while the pointer crosses to the popover and rests on it', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.pointerLeave('a');
    rig.advance(HELP_CLOSE_DELAY_MS - 10);
    help.popoverEnter();
    rig.advance(5000);
    expect(help.open).toBe('a');
    help.popoverLeave();
    rig.advance(HELP_CLOSE_DELAY_MS);
    expect(help.open).toBeNull();
  });

  it('stays open when the pointer comes back to the "?" in time', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.pointerLeave('a');
    rig.advance(HELP_CLOSE_DELAY_MS - 10);
    help.pointerEnter('a', 'mouse');
    rig.advance(5000);
    expect(help.open).toBe('a');
    expect(rig.log).toEqual(['show a']);
  });

  it('opens nothing for a finger: a touch, or the scroll that starts on a "?", is not a hover', () => {
    help.pointerEnter('a', 'touch');
    rig.advance(5000);
    expect(rig.log).toEqual([]);
    expect(rig.timerCount).toBe(0);
  });

  it('replaces the popover of another "?" once the pointer rests on this one', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.pointerLeave('a');
    help.pointerEnter('b', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    expect(help.open).toBe('b');
    expect(rig.log).toEqual(['show a', 'hide a', 'show b']);
  });

  it('closes the old popover when the pointer passed over another "?" without resting', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.pointerLeave('a');
    help.pointerEnter('b', 'mouse');
    rig.advance(100);
    help.pointerLeave('b');
    rig.advance(5000);
    expect(help.open).toBeNull();
    expect(rig.log).toEqual(['show a', 'hide a']);
  });
});

describe('clicking a "?"', () => {
  it('opens at once and pins, so leaving does not close it', () => {
    help.pointerEnter('a', 'mouse');
    help.click('a');
    expect(help.open).toBe('a');
    expect(help.pinned).toBe(true);
    help.pointerLeave('a');
    rig.advance(5000);
    expect(help.open).toBe('a');
    expect(rig.log).toEqual(['show a']);
  });

  it('pins a popover that hovering opened, and closes a pinned one', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.click('a');
    expect(help.pinned).toBe(true);
    expect(rig.log).toEqual(['show a']);
    help.click('a');
    expect(help.open).toBeNull();
    expect(rig.log).toEqual(['show a', 'hide a']);
  });

  it('opens by touch, which has no hover', () => {
    help.pointerEnter('a', 'touch');
    help.click('a');
    expect(help.open).toBe('a');
    expect(help.pinned).toBe(true);
  });

  it('is not displaced by pointing at another "?", but by clicking it', () => {
    help.click('a');
    help.pointerEnter('b', 'mouse');
    rig.advance(5000);
    expect(help.open).toBe('a');
    help.pointerLeave('b');
    help.click('b');
    expect(help.open).toBe('b');
    expect(help.pinned).toBe(true);
    expect(rig.log).toEqual(['show a', 'hide a', 'show b']);
  });

  it('is pinned by a press inside the popover', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.popoverPress();
    help.popoverLeave();
    rig.advance(5000);
    expect(help.open).toBe('a');
    expect(help.pinned).toBe(true);
  });
});

describe('the keyboard focus', () => {
  it('opens a popover after the delay, and closes it when the focus leaves', () => {
    help.focus('a', true);
    rig.advance(HELP_OPEN_DELAY_MS);
    expect(help.open).toBe('a');
    help.blur('a');
    expect(help.open).toBeNull();
  });

  it('opens nothing when the focus did not come from the keyboard', () => {
    help.focus('a', false);
    rig.advance(5000);
    expect(rig.log).toEqual([]);
  });

  it('opens nothing when the focus moves on before the delay', () => {
    help.focus('a', true);
    rig.advance(HELP_OPEN_DELAY_MS - 1);
    help.blur('a');
    rig.advance(5000);
    expect(rig.log).toEqual([]);
  });

  it('keeps a pinned popover open when the focus leaves', () => {
    help.focus('a', true);
    rig.advance(HELP_OPEN_DELAY_MS);
    help.click('a');
    help.blur('a');
    expect(help.open).toBe('a');
  });
});

describe('Esc and presses elsewhere', () => {
  it('Esc closes a pinned popover and says which "?" gets the focus back', () => {
    help.click('a');
    expect(help.escape()).toBe('a');
    expect(help.open).toBeNull();
  });

  it('Esc closes a popover that hovering opened', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    expect(help.escape()).toBe('a');
    expect(help.open).toBeNull();
  });

  it('Esc before the delay is over cancels the opening', () => {
    help.pointerEnter('a', 'mouse');
    expect(help.escape()).toBe('a');
    rig.advance(5000);
    expect(rig.log).toEqual([]);
  });

  it('Esc with nothing open does nothing', () => {
    expect(help.escape()).toBeNull();
    expect(rig.log).toEqual([]);
  });

  it('a press elsewhere closes a pinned popover, and keeps the timers clean', () => {
    help.click('a');
    help.outsidePress();
    expect(help.open).toBeNull();
    expect(rig.timerCount).toBe(0);
  });

  it('does not reopen after Esc while the pointer is still on the "?"', () => {
    help.pointerEnter('a', 'mouse');
    rig.advance(HELP_OPEN_DELAY_MS);
    help.escape();
    rig.advance(5000);
    expect(rig.log).toEqual(['show a', 'hide a']);
  });
});

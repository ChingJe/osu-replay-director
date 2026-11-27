import { describe, expect, it } from 'vitest';
import { windowKeyAction } from '../src/app/app-menu.ts';
import type { KeyInput } from '../src/app/app-menu.ts';

function press(key: string, modifiers: Partial<KeyInput> = {}): KeyInput {
  return {
    type: 'keyDown',
    key,
    control: false,
    meta: false,
    shift: false,
    alt: false,
    ...modifiers,
  };
}

describe('windowKeyAction', () => {
  it('toggles full screen with F11, with the developer tools on or off', () => {
    for (const devTools of [true, false]) {
      expect(windowKeyAction(press('F11'), devTools)).toBe('toggleFullScreen');
    }
    expect(windowKeyAction(press('F11', { type: 'keyUp' }), false)).toBeNull();
    expect(windowKeyAction(press('F11', { control: true }), false)).toBeNull();
  });

  it('opens the developer tools with F12 only when they are on', () => {
    expect(windowKeyAction(press('F12'), true)).toBe('toggleDevTools');
    expect(windowKeyAction(press('F12'), false)).toBeNull();
    expect(windowKeyAction(press('F12', { shift: true }), true)).toBeNull();
  });

  it('leaves every chord of the page’s shortcuts to the page, developer tools on or off', () => {
    const chords = [
      // Clear In (Premiere), clear Out, clear both.
      press('I', { control: true, shift: true }),
      press('O', { control: true, shift: true }),
      press('X', { control: true, shift: true }),
      // Meta+Alt+I, and Alt+I (clear In in Resolve).
      press('i', { meta: true, alt: true }),
      press('i', { alt: true }),
      // What a browser or Electron's menu would take.
      press('r', { control: true }),
      press('R', { control: true, shift: true }),
      press('r', { meta: true }),
      press('w', { control: true }),
      press('+', { control: true }),
      press('=', { control: true }),
      press('-', { control: true }),
      press('0', { control: true }),
      press('Alt'),
      press('ArrowLeft', { alt: true }),
      press('ArrowRight', { alt: true }),
      // The volume keys: Ctrl+F4 closes a window in Windows applications, here it mutes.
      press('F4', { control: true }),
      press('ArrowUp', { alt: true }),
      press('ArrowDown', { alt: true }),
      press('F5'),
      press('F1'),
      press('f'),
    ];
    for (const input of chords) {
      for (const devTools of [true, false]) {
        expect(windowKeyAction(input, devTools), JSON.stringify(input)).toBeNull();
      }
    }
  });
});

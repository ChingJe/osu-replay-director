import { describe, expect, it } from 'vitest';
import { applicationMenuTemplate, windowKeyAction } from '../src/app-menu.ts';
import type { KeyInput } from '../src/app-menu.ts';

function press(key: string, modifiers: Partial<KeyInput> = {}): KeyInput {
  return {
    type: 'keyDown',
    key,
    code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : key,
    control: false,
    meta: false,
    shift: false,
    alt: false,
    ...modifiers,
  };
}

describe('applicationMenuTemplate', () => {
  it('gives Windows and Linux no menu', () => {
    expect(applicationMenuTemplate('win32')).toBeNull();
    expect(applicationMenuTemplate('linux')).toBeNull();
  });

  it('gives macOS the app menu and an Edit menu of editing roles only', () => {
    const template = applicationMenuTemplate('darwin');
    expect(template).not.toBeNull();
    expect(template!.map((item) => item.role ?? item.label)).toEqual(['appMenu', 'Edit']);
    const edit = template![1]!.submenu as { role?: string; type?: string }[];
    expect(edit.filter((item) => item.type !== 'separator').map((item) => item.role)).toEqual([
      'undo',
      'redo',
      'cut',
      'copy',
      'paste',
      'selectAll',
    ]);
  });
});

describe('windowKeyAction', () => {
  it('toggles full screen with F11 in every build', () => {
    for (const platform of ['win32', 'linux', 'darwin'] as const) {
      for (const dev of [true, false]) {
        expect(windowKeyAction(press('F11'), platform, dev)).toBe('toggleFullScreen');
      }
    }
    expect(windowKeyAction(press('F11', { type: 'keyUp' }), 'win32', false)).toBeNull();
    expect(windowKeyAction(press('F11', { control: true }), 'win32', false)).toBeNull();
  });

  it('opens the developer tools and reloads in development builds only', () => {
    const cases = [
      {
        input: press('I', { control: true, shift: true }),
        platform: 'win32',
        action: 'toggleDevTools',
      },
      { input: press('F12'), platform: 'linux', action: 'toggleDevTools' },
      {
        input: press('i', { meta: true, alt: true }),
        platform: 'darwin',
        action: 'toggleDevTools',
      },
      { input: press('r', { control: true }), platform: 'win32', action: 'reload' },
      { input: press('R', { control: true, shift: true }), platform: 'linux', action: 'reload' },
      { input: press('r', { meta: true }), platform: 'darwin', action: 'reload' },
    ] as const;
    for (const { input, platform, action } of cases) {
      expect(windowKeyAction(input, platform, true)).toBe(action);
      expect(windowKeyAction(input, platform, false)).toBeNull();
    }
  });

  it('leaves every other key to the page', () => {
    for (const input of [
      press('r'),
      press('i', { control: true }),
      press('r', { meta: true }),
      press('r', { control: true, alt: true }),
      press('F1'),
      press('f'),
      press('F12', { shift: true }),
    ]) {
      expect(windowKeyAction(input, 'win32', true)).toBeNull();
    }
    // Option on macOS changes the character; the physical key still counts.
    expect(
      windowKeyAction({ ...press('i', { meta: true, alt: true }), key: 'ˆ' }, 'darwin', true),
    ).toBe('toggleDevTools');
    // On macOS the command key is Cmd, not Ctrl.
    expect(windowKeyAction(press('r', { control: true }), 'darwin', true)).toBeNull();
  });
});

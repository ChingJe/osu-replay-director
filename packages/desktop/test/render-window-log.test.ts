import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { logRenderWindow } from '../src/windows/render-window-log.ts';
import type { RenderWindowEvents } from '../src/windows/render-window-log.ts';

function setup() {
  const contents = new EventEmitter();
  const lines: string[] = [];
  logRenderWindow(contents as unknown as RenderWindowEvents, {
    note: (message) => lines.push(`note ${message}`),
    warn: (message) => lines.push(`warn ${message}`),
  });
  return { contents, lines };
}

describe('logRenderWindow', () => {
  it('notes that the window opened and its page loaded', () => {
    const { contents, lines } = setup();
    contents.emit('did-finish-load');
    expect(lines).toEqual(['note Render window: opened.', 'note Render window: the page loaded.']);
  });

  it('warns of a page that failed to load, without its address', () => {
    const { contents, lines } = setup();
    contents.emit(
      'did-fail-load',
      {},
      -6,
      'ERR_FILE_NOT_FOUND',
      'file:///secret/export.html',
      true,
    );
    expect(lines.at(-1)).toBe(
      'warn Render window: the page failed to load (ERR_FILE_NOT_FOUND, code -6).',
    );
    expect(lines.join('')).not.toContain('secret');
  });

  it('does not count a cancelled load or a failed subframe as a failure', () => {
    const { contents, lines } = setup();
    contents.emit('did-fail-load', {}, -3, 'ERR_ABORTED', 'x', true);
    contents.emit('did-fail-load', {}, -6, 'ERR_FILE_NOT_FOUND', 'x', false);
    expect(lines).toEqual(['note Render window: opened.']);
  });

  it('warns when the page stops responding and notes when it answers again', () => {
    const { contents, lines } = setup();
    contents.emit('unresponsive');
    contents.emit('responsive');
    expect(lines.slice(1)).toEqual([
      'warn Render window: the page stopped responding.',
      'note Render window: the page responds again.',
    ]);
  });

  it('warns when the page process goes away, except for a normal exit', () => {
    const { contents, lines } = setup();
    contents.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
    contents.emit('render-process-gone', {}, { reason: 'crashed', exitCode: 139 });
    expect(lines.slice(1)).toEqual([
      "warn Render window: the page's process went away (crashed, exit code 139).",
    ]);
  });
});

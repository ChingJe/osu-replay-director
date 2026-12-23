/** The YouTube tab's line about the website's data, when the data changes while a template is typed in. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YoutubePanel } from '../src/thumbnail/youtube-panel.ts';
import { FakeElement, fireOnDocument, installFakeDom } from './fake-dom.ts';

beforeEach(() => {
  vi.useFakeTimers();
  installFakeDom();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function panel() {
  const data = { lacking: false };
  const made = new YoutubePanel({
    templates: () => ({ title: '', description: '' }),
    values: () => ({}),
    data: () => 'ready',
    commit: () => {},
    toast: () => {},
    line: () => (data.lacking ? document.createElement('aside') : null),
  });
  const root = made.element as unknown as FakeElement;
  const field = (name: string) => root.querySelector(`[data-yt="${name}"]`)!;
  for (const name of ['title', 'description']) Object.assign(field(name), { value: '' });
  const lines = () => root.querySelectorAll('aside').length;
  const leave = (name: string, to: FakeElement | null) => {
    field(name).dispatch('blur');
    FakeElement.focused = to;
    vi.runAllTimers();
  };
  return { made, root, data, field, lines, leave };
}

describe('the line of the YouTube tab', () => {
  it('waits while a template is typed in, and is drawn when the templates are left', () => {
    const { made, data, field, lines, leave } = panel();
    field('title').focus();
    data.lacking = true;
    made.update();
    expect(lines()).toBe(0);
    leave('title', field('description'));
    expect(lines()).toBe(0);
    leave('description', null);
    expect(lines()).toBe(1);
  });

  it('waits for a button that is pressed to be let go, which it would move', () => {
    const { made, root, data, field, lines, leave } = panel();
    field('title').focus();
    data.lacking = true;
    made.update();
    root.querySelector('[data-yt-copy="title"]')!.dispatch('pointerdown');
    leave('title', null);
    expect(lines()).toBe(0);
    fireOnDocument('pointerup');
    vi.runAllTimers();
    expect(lines()).toBe(1);
  });
});

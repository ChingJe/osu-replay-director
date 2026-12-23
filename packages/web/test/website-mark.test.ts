/** The mark in the monitor's header: what it says, where a press goes, and its narrow form. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WebsiteBadge } from '../src/project/website-hint.ts';
import { WebsiteMark } from '../src/studio/monitor/website-mark.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

const SETUP: WebsiteBadge = { kind: 'setup', text: 'NO WEBSITE DATA', tip: null };
const OLD: WebsiteBadge = { kind: 'old', text: 'WEBSITE DATA OF 20 DEC', tip: 'Old data.' };

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

function mark() {
  const pressed: string[] = [];
  const beside = new FakeElement('button');
  const made = new WebsiteMark(
    {
      explain: () => pressed.push('explain'),
      showProject: () => pressed.push('project'),
    },
    () => beside as unknown as HTMLElement,
  );
  return { made, element: made.element as unknown as FakeElement, beside, pressed };
}

describe('the mark about the website’s data', () => {
  it('is not there while there is nothing to say', () => {
    const { made, element } = mark();
    made.update(null);
    expect(element.hidden).toBe(true);
  });

  it('hands the focus it holds to the control beside it when it goes', () => {
    const { made, element, beside } = mark();
    made.update(SETUP);
    element.focus();
    made.update(OLD);
    expect(FakeElement.focused).toBe(element);
    made.update(null);
    expect(FakeElement.focused).toBe(beside);
  });

  it('takes no focus from elsewhere when it goes', () => {
    const { made } = mark();
    made.update(SETUP);
    made.update(null);
    expect(FakeElement.focused).toBeNull();
  });

  it('explains the API where it is not set up, and else shows the project’s panel', () => {
    const { made, element, pressed } = mark();
    made.update(SETUP);
    element.click();
    expect(element.getAttribute('aria-haspopup')).toBe('dialog');
    made.update(OLD);
    element.click();
    expect(element.getAttribute('aria-haspopup')).toBeNull();
    expect(pressed).toEqual(['explain', 'project']);
  });

  it('is a button named by its words, which the tip takes over when they have no room', () => {
    const { made, element } = mark();
    made.update(OLD);
    expect(element.getAttribute('aria-label')).toBe('WEBSITE DATA OF 20 DEC');
    expect(element.getAttribute('data-tip')).toBe('Old data.');
    made.tip(true);
    expect(element.getAttribute('data-tip')).toBe('WEBSITE DATA OF 20 DEC. Old data.');
    made.update(SETUP);
    expect(element.getAttribute('data-tip')).toBeNull();
    made.tip(true);
    expect(element.getAttribute('data-tip')).toBe('NO WEBSITE DATA');
  });
});

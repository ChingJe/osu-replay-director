/** The project panel's Website data: what is off, and what each row says. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneLooks } from '@ord/core';
import type { WebsiteKeep } from '../src/studio/control/website-keep.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { projectPanel } from '../src/studio/panel/project-panel.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';
import { loadProject, newState } from './project-fixtures.ts';

vi.mock('../src/page-log.ts', () => ({ logToApp: () => {} }));

beforeEach(() => {
  installFakeDom();
});
afterEach(() => vi.unstubAllGlobals());

type Shown = Pick<
  WebsiteKeep,
  'on' | 'available' | 'loading' | 'busy' | 'dataOf' | 'connected' | 'setKeep' | 'update'
>;

const DATA_OF = new Date(2026, 11, 22, 14, 5).getTime();

function panel(shown: Partial<Shown> = {}) {
  const keeper: Shown = {
    on: false,
    available: true,
    loading: false,
    busy: null,
    dataOf: DATA_OF,
    connected: true,
    setKeep: vi.fn(),
    update: vi.fn(),
    ...shown,
  };
  const ctx = {
    state: newState(loadProject('k', builtinSceneLooks())),
    keeper,
    websiteLine: () => null,
    videoNeeds: () => ({ boards: [] }),
    openMixer: () => {},
  } as unknown as PanelContext;
  const root = new FakeElement('div');
  root.append(...(projectPanel(ctx) as unknown as FakeElement[]));
  const keep = root.querySelector('[data-switch="project-keepWebsite"]')!;
  const update = root.querySelector('[data-studio="website-update"]');
  const disabled = (node: FakeElement) => (node as unknown as { disabled: boolean }).disabled;
  const rowTip = (node: FakeElement) => {
    let at: FakeElement | null = node;
    while (at !== null && at.dataset.tip === undefined) at = at.parentElement;
    return at?.dataset.tip;
  };
  return { root, keeper, keep, update, disabled, rowTip };
}

describe('Website data of the project panel', () => {
  it('shows the switch, the date of the data and no update while it follows the website', () => {
    const { root, keep, update, disabled, rowTip } = panel();
    expect(root.textContent).toContain('Website data');
    expect(root.textContent).toContain('Data of22 Dec 2026, 14:05');
    expect(keep.getAttribute('aria-checked')).toBe('false');
    expect(disabled(keep)).toBe(false);
    expect(rowTip(keep)).toBe(
      'The preview and every export use the data as it is now, also offline. It is saved in the project.',
    );
    expect(update).toBeNull();
  });

  it('cannot keep without any data, and says so; nor while it is still coming', () => {
    const none = panel({ available: false, dataOf: null });
    expect(none.disabled(none.keep)).toBe(true);
    expect(none.rowTip(none.keep)).toBe('There is no website data to keep yet.');
    expect(none.root.textContent).toContain('Data of—');
    const coming = panel({ loading: true });
    expect(coming.disabled(coming.keep)).toBe(true);
  });

  it('offers the update once it keeps the data, off without the API and while at work', () => {
    const kept = panel({ on: true, available: false });
    expect(kept.keep.getAttribute('aria-checked')).toBe('true');
    expect(kept.disabled(kept.keep)).toBe(false);
    expect(kept.disabled(kept.update!)).toBe(false);
    expect(kept.rowTip(kept.update!)).toBe('Asks the osu! website again and keeps the new data');
    kept.update!.click();
    expect(kept.keeper.update).toHaveBeenCalledOnce();
    const offline = panel({ on: true, connected: false });
    expect(offline.disabled(offline.update!)).toBe(true);
    const updating = panel({ on: true, busy: 'updating' });
    expect(updating.disabled(updating.update!)).toBe(true);
    expect(updating.update!.textContent).toBe('Updating…');
    expect(kept.update!.textContent).toBe('Update now');
    expect(updating.disabled(updating.keep)).toBe(false);
    const givenUp = panel({ busy: 'updating' });
    expect(givenUp.disabled(givenUp.keep)).toBe(true);
    const keeping = panel({ busy: 'keeping' });
    expect(keeping.keep.getAttribute('aria-checked')).toBe('true');
    expect(keeping.disabled(keeping.keep)).toBe(true);
  });
});

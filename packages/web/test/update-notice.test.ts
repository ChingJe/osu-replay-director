import { describe, expect, it, vi } from 'vitest';
import type { UpdateStatus } from '@ord/core';
import { announceUpdate, shouldAnnounce } from '../src/shell/update-notice.ts';
import type { UpdateNoticeDeps } from '../src/shell/update-notice.ts';
import { updateStateText } from '../src/settings/update-rows.ts';

const status = (patch: Partial<UpdateStatus> = {}): UpdateStatus => ({
  enabled: true,
  currentVersion: '0.1.0',
  available: { version: '0.2.0', url: 'https://example.test/releases/tag/v0.2.0' },
  dismissedVersion: null,
  checkedAt: 1_000,
  failed: false,
  releasesUrl: 'https://example.test/releases',
  ...patch,
});

function setup(answer: UpdateStatus | Error) {
  const toasts: { message: string; actions: { label: string; run(): void }[] }[] = [];
  const deps = {
    check: vi.fn(async () => {
      if (answer instanceof Error) throw answer;
      return answer;
    }),
    dismiss: vi.fn(async () => null),
    show: ((message: string, _kind: unknown, options: { actions?: never[] } = {}) => {
      toasts.push({ message, actions: options.actions ?? [] });
      return { dismiss() {} };
    }) as UpdateNoticeDeps['show'],
    open: vi.fn(),
  } satisfies UpdateNoticeDeps;
  return { deps, toasts };
}

describe('the notice of a newer version', () => {
  it('asks the start-up check, not the manual one, and offers the release page and a dismissal', async () => {
    const { deps, toasts } = setup(status());
    await announceUpdate(deps);
    expect(deps.check).toHaveBeenCalledWith({ manual: false });
    expect(toasts).toHaveLength(1);
    expect(toasts[0]?.message).toContain('0.2.0');
    toasts[0]?.actions[0]?.run();
    expect(deps.open).toHaveBeenCalledWith('https://example.test/releases/tag/v0.2.0');
    toasts[0]?.actions[1]?.run();
    expect(deps.dismiss).toHaveBeenCalledWith('0.2.0');
  });

  it('shows nothing when there is no newer version, it was dismissed, or the check is off', async () => {
    for (const answer of [
      status({ available: null }),
      status({ dismissedVersion: '0.2.0' }),
      status({ enabled: false }),
    ]) {
      const { deps, toasts } = setup(answer);
      await announceUpdate(deps);
      expect(toasts).toHaveLength(0);
    }
  });

  it('announces a version newer than the dismissed one', () => {
    expect(shouldAnnounce(status({ dismissedVersion: '0.1.5' }))).toBe(true);
  });

  it('says nothing when the check fails', async () => {
    const { deps, toasts } = setup(new Error('no connection'));
    await expect(announceUpdate(deps)).resolves.toBeUndefined();
    expect(toasts).toHaveLength(0);
  });
});

describe('what the settings row says', () => {
  const now = 1_000 + 3 * 3600 * 1000;
  it('describes each state', () => {
    expect(updateStateText(status({ enabled: false }), now)).toMatch(/^Off\./);
    expect(updateStateText(status(), now)).toContain('Version 0.2.0 is available');
    expect(updateStateText(status({ available: null }), now)).toBe(
      'You have the latest version, 0.1.0 (checked 3 h ago).',
    );
    expect(updateStateText(status({ available: null, checkedAt: null }), now)).toContain(
      'Not checked yet',
    );
    expect(updateStateText(status({ available: null, failed: true }), now)).toBe(
      'Last check failed — will try again later.',
    );
  });
});

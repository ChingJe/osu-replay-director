import { describe, expect, it } from 'vitest';
import type { ExportState } from '../src/api-export.ts';
import { isFinishedItem } from '../src/export/queue-item.ts';

describe('isFinishedItem', () => {
  it('is true once the job is done, failed or cancelled', () => {
    for (const state of ['done', 'failed', 'cancelled'] satisfies ExportState[]) {
      expect(isFinishedItem({ state })).toBe(true);
    }
  });

  it('is false while the job waits or runs', () => {
    for (const state of ['queued', 'running', 'cancelling'] satisfies ExportState[]) {
      expect(isFinishedItem({ state })).toBe(false);
    }
  });
});

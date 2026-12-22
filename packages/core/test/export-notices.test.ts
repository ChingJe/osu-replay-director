import { describe, expect, it } from 'vitest';
import { DEFAULT_EXPORT_NOTICES, parseExportNotices } from '../src/index.ts';

const ON = { taskbarProgress: true, flashWhenFinished: true, keepAwake: true };

describe('the notices of the export queue', () => {
  it('are on in settings that say nothing of them, or nothing that can be read', () => {
    expect(DEFAULT_EXPORT_NOTICES).toEqual(ON);
    for (const stored of [undefined, null, 'off', 0, [], {}, { taskbarProgress: 'no' }]) {
      expect(parseExportNotices(stored)).toEqual(ON);
    }
  });

  it('are off one by one', () => {
    expect(parseExportNotices({ keepAwake: false })).toEqual({ ...ON, keepAwake: false });
    expect(parseExportNotices({ taskbarProgress: false, flashWhenFinished: false })).toEqual({
      ...ON,
      taskbarProgress: false,
      flashWhenFinished: false,
    });
  });
});

import { describe, expect, it } from 'vitest';
import { API_ERROR_CODES, IPC_CHANNELS, isIpcChannel } from '../src/api.ts';

describe('IPC channel list', () => {
  it('accepts every listed channel', () => {
    for (const channel of IPC_CHANNELS) expect(isIpcChannel(channel)).toBe(true);
  });

  it('rejects unknown channels and non-strings', () => {
    for (const value of [
      '',
      'app',
      'app.info ',
      'APP.INFO',
      'constructor',
      '__proto__',
      'toString',
      42,
      null,
      undefined,
      {},
    ]) {
      expect(isIpcChannel(value)).toBe(false);
    }
  });

  it('has no duplicates', () => {
    expect(new Set(IPC_CHANNELS).size).toBe(IPC_CHANNELS.length);
  });
});

describe('API error codes', () => {
  it('does not include the upload-only codes', () => {
    expect(API_ERROR_CODES).not.toContain('NO_FILE');
    expect(API_ERROR_CODES).not.toContain('UPLOAD_TOO_LARGE');
  });
});

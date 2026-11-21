import { describe, expect, it } from 'vitest';
import { windowsSystemProgram } from '../src/fs/windows-system.ts';

describe('windowsSystemProgram', () => {
  it('names the program by its full path in System32', () => {
    expect(windowsSystemProgram('reg.exe', { SystemRoot: 'D:\\WINNT' })).toBe(
      'D:\\WINNT\\System32\\reg.exe',
    );
    expect(windowsSystemProgram('taskkill.exe', { SystemRoot: 'C:\\Windows' })).toBe(
      'C:\\Windows\\System32\\taskkill.exe',
    );
  });

  it('falls back to C:\\Windows when SystemRoot is missing, relative or not on a drive', () => {
    expect(windowsSystemProgram('reg.exe', {})).toBe('C:\\Windows\\System32\\reg.exe');
    expect(windowsSystemProgram('reg.exe', { SystemRoot: '.' })).toBe(
      'C:\\Windows\\System32\\reg.exe',
    );
    expect(windowsSystemProgram('reg.exe', { SystemRoot: '\\\\host\\share\\Windows' })).toBe(
      'C:\\Windows\\System32\\reg.exe',
    );
    expect(windowsSystemProgram('reg.exe', { SystemRoot: '' })).toBe(
      'C:\\Windows\\System32\\reg.exe',
    );
  });
});

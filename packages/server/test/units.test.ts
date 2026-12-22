import { describe, expect, it } from 'vitest';
import { fileIndexKey } from '@ord/core';
import { OrdError } from '../src/errors.ts';
import { MAX_ID_BYTES, sanitizeId } from '../src/ids.ts';
import { safeEntrySegments, toExtractError } from '../src/import/extract.ts';
import { resolveInIndex } from '../src/model/file-index.ts';
import { resolveImportTarget } from '../src/import/importer.ts';

describe('sanitizeId', () => {
  it('keeps names almost verbatim', () => {
    expect(sanitizeId('1234567 Some Artist - Some Title')).toBe('1234567 Some Artist - Some Title');
    expect(sanitizeId('some_skin ([Author] _ Helper _ Various)')).toBe(
      'some_skin ([Author] _ Helper _ Various)',
    );
    expect(sanitizeId('曲名 テスト #1 100% & more')).toBe('曲名 テスト #1 100% & more');
  });

  it('keeps different file names different', () => {
    const ids = ['a b', 'a_b', 'a(b)', 'a[b]', 'Song (TV Size)', 'Song [TV Size]'].map(sanitizeId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('removes separators, control and Windows-reserved characters', () => {
    expect(sanitizeId('a/b\\c')).toBe('abc');
    expect(sanitizeId('a<b>c:d"e|f?g*h')).toBe('abcdefgh');
    expect(sanitizeId('a\u0000b\u001fc\u007fd')).toBe('abcd');
  });

  it('never yields a path-like, hidden or padded name', () => {
    expect(sanitizeId('..')).toBeNull();
    expect(sanitizeId('.')).toBeNull();
    expect(sanitizeId('///')).toBeNull();
    expect(sanitizeId(' . . ')).toBeNull();
    expect(sanitizeId('../../etc/passwd')).toBe('etcpasswd');
    expect(sanitizeId('.hidden')).toBe('hidden');
    expect(sanitizeId('  name. ')).toBe('name');
  });

  it('limits the length without splitting a surrogate pair', () => {
    expect(sanitizeId('x'.repeat(500))).toHaveLength(100);

    const id = sanitizeId(`${'x'.repeat(99)}😀😀`)!;
    expect([...id]).toHaveLength(100);
    expect(id.endsWith('😀')).toBe(true);
    expect(() => encodeURIComponent(id)).not.toThrow();

    expect(sanitizeId('a\ud83db')).toBe('ab');
    expect(sanitizeId(`${'x'.repeat(99)} y`)).toBe('x'.repeat(99));
  });
});

describe('sanitizeId size limits', () => {
  it.each([
    ['4-byte characters', '𠮷'.repeat(120)],
    ['3-byte characters', '漢'.repeat(120)],
    ['mixed widths', 'aé漢😀'.repeat(60)],
    ['a multi-byte character straddling the byte limit', 'a'.repeat(2) + '漢'.repeat(99)],
  ])('caps %s at one path segment', (_label, name) => {
    const id = sanitizeId(name)!;
    expect(Buffer.byteLength(id, 'utf-8')).toBeLessThanOrEqual(MAX_ID_BYTES);
    expect(id.length).toBeLessThanOrEqual(MAX_ID_BYTES);
    expect([...id].length).toBeLessThanOrEqual(100);
    // Truncated on a code-point boundary: it is a prefix and still encodable.
    expect(name.startsWith(id)).toBe(true);
    expect(() => encodeURIComponent(id)).not.toThrow();
  });

  it('uses the full budget', () => {
    expect([...sanitizeId('𠮷'.repeat(120))!]).toHaveLength(63); // 63 * 4 = 252 bytes
    expect([...sanitizeId('漢'.repeat(120))!]).toHaveLength(85); // 85 * 3 = 255 bytes
  });
});

describe('toExtractError', () => {
  const errno = (code: string): Error =>
    Object.assign(new Error(`${code}: something, open '/srv/secret/data/tmp/x/y'`), {
      code,
      syscall: 'open',
      path: '/srv/secret/data/tmp/x/y',
    });

  it.each([
    ['ENOSPC', 'NO_SPACE'],
    ['EACCES', 'WRITE_FAILED'],
    ['EROFS', 'WRITE_FAILED'],
    ['EMFILE', 'INTERNAL'],
    ['EIO', 'FOLDER_UNREACHABLE'],
  ])('reports %s as a local error, not a broken archive', (code, reported) => {
    const error = toExtractError(errno(code));
    expect(error).toMatchObject({ code: reported });
    expect(error.message).not.toContain('/srv');
    expect(error.cause).toMatchObject({ code });
  });

  it.each(['EEXIST', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG'])(
    'reports %s as a fault of the archive',
    (code) => {
      const error = toExtractError(errno(code));
      expect(error).toMatchObject({ code: 'INVALID_ARCHIVE' });
      expect(error.message).not.toContain('/srv');
      expect(error.cause).toMatchObject({ code });
    },
  );

  it('reports zip format errors as a fault of the archive and passes API errors through', () => {
    expect(
      toExtractError(new Error('end of central directory record signature not found')),
    ).toMatchObject({
      code: 'INVALID_ARCHIVE',
    });
    const original = new OrdError('TOO_MANY_FILES', 'too many');
    expect(toExtractError(original)).toBe(original);
  });
});

describe('file index lookup', () => {
  it('ignores case, backslashes and leading ./', () => {
    expect(fileIndexKey('Audio.MP3')).toBe('audio.mp3');
    expect(fileIndexKey('./Audio.mp3')).toBe('audio.mp3');
    expect(fileIndexKey('.\\SB\\Bg.jpg')).toBe('sb/bg.jpg');
    expect(fileIndexKey('././/a/./b.png')).toBe('a/./b.png');
    expect(fileIndexKey('.hidden.png')).toBe('.hidden.png');
    expect(fileIndexKey('../x.png')).toBe('../x.png');

    const files = { 'audio.mp3': 'Audio.mp3', 'sb/bg.jpg': 'SB/bg.jpg' };
    expect(resolveInIndex(files, './AUDIO.mp3')).toBe('Audio.mp3');
    expect(resolveInIndex(files, '.\\sb\\BG.JPG')).toBe('SB/bg.jpg');
    expect(resolveInIndex(files, 'missing.mp3')).toBeNull();
    expect(resolveInIndex(files, '../audio.mp3')).toBeNull();
  });
});

describe('resolveImportTarget', () => {
  it('maps extensions to kinds, ignoring case and folders of any platform', () => {
    expect(resolveImportTarget('My Map.OSZ')).toEqual({ kind: 'beatmapset', id: 'My Map' });
    expect(resolveImportTarget('C:\\Users\\me\\cool.skin.osk')).toEqual({
      kind: 'skin',
      id: 'cool.skin',
    });
    expect(resolveImportTarget('/home/me/Downloads/123 Artist - Title.osz')).toEqual({
      kind: 'beatmapset',
      id: '123 Artist - Title',
    });
  });

  it('rejects other extensions and unusable names', () => {
    expect(() => resolveImportTarget('archive.zip')).toThrow(OrdError);
    expect(() => resolveImportTarget('map.osz.exe')).toThrow(OrdError);
    expect(() => resolveImportTarget('noextension')).toThrow(OrdError);
    expect(() => resolveImportTarget('.osz')).toThrow(OrdError);
    expect(() => resolveImportTarget('???.osk')).toThrow(OrdError);
    expect(() => resolveImportTarget(' . .osk')).toThrow(OrdError);
  });
});

describe('safeEntrySegments', () => {
  it('splits ordinary paths', () => {
    expect(safeEntrySegments('a/b/c.png')).toEqual(['a', 'b', 'c.png']);
    expect(safeEntrySegments('dir\\file.wav')).toEqual(['dir', 'file.wav']);
    expect(safeEntrySegments('./a//b/')).toEqual(['a', 'b']);
    expect(safeEntrySegments('a..b/..c')).toEqual(['a..b', '..c']);
  });

  it.each([
    '../x',
    'a/../../x',
    '..\\x',
    'a/..',
    '/etc/passwd',
    '\\\\server\\share',
    'C:/x',
    'c:\\x',
    'a\0b',
  ])('rejects %j', (name) => {
    expect(() => safeEntrySegments(name)).toThrow(OrdError);
  });
});

import { describe, expect, it } from 'vitest';
import {
  API_ERROR_CODES,
  IPC_CHANNELS,
  IPC_EVENTS,
  isIpcChannel,
  isIpcEventName,
} from '../src/api.ts';
import { LIBRARY_SOURCES } from '../src/api-library.ts';
import {
  DEFAULT_SKIN_ID,
  builtinSkinId,
  findByHash,
  formatLibraryId,
  isLocalSource,
  parseLibraryId,
} from '../src/library/ids.ts';
import { ordUrl } from '../src/library/ord-url.ts';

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

describe('IPC event list', () => {
  it('accepts every listed event and nothing else', () => {
    for (const event of IPC_EVENTS) expect(isIpcEventName(event)).toBe(true);
    for (const value of ['', 'library', 'library.changed ', '__proto__', 'app.info', 7, null]) {
      expect(isIpcEventName(value)).toBe(false);
    }
  });
});

describe('library ids', () => {
  it('are written as <source>:<id> and read back', () => {
    for (const source of LIBRARY_SOURCES) {
      for (const id of ['x', 'My Song [Hard]', 'a:b', '日本語']) {
        const text = formatLibraryId({ source, id });
        expect(text).toBe(`${source}:${id}`);
        expect(parseLibraryId(text)).toEqual({ source, id });
      }
    }
  });

  it('need a known source and a non-empty id', () => {
    for (const value of [
      '',
      'clean',
      ':clean',
      'builtin:',
      'Builtin:clean',
      'library:clean',
      'imported',
      '__proto__:x',
      'toString:x',
    ]) {
      expect(parseLibraryId(value)).toBeNull();
    }
  });

  it('name built-in skins builtin:<folder>, Clean being the default', () => {
    expect(builtinSkinId('neon')).toBe('builtin:neon');
    expect(DEFAULT_SKIN_ID).toBe('builtin:clean');
  });
});

it('findByHash finds a replay by its file hash in any source that has it', () => {
  const [one, two] = ['a', 'b'].map((letter) => letter.repeat(32));
  const listed = [
    { id: `stable:${one}` },
    { id: `imported:${'c'.repeat(32)}`, alsoIn: [`stable:${'d'.repeat(32)}`, `lazer:${two}`] },
  ];
  expect(findByHash(listed, one!)).toBe(listed[0]);
  expect(findByHash(listed, two!)).toBe(listed[1]);
  expect(findByHash(listed, 'e'.repeat(32))).toBeUndefined();
});

describe('isLocalSource', () => {
  it('accepts the local installations only', () => {
    expect(isLocalSource('stable')).toBe(true);
    expect(isLocalSource('lazer')).toBe(true);
    expect(isLocalSource('imported')).toBe(false);
    expect(isLocalSource('Stable')).toBe(false);
    expect(isLocalSource(undefined)).toBe(false);
  });
});

describe('ordUrl', () => {
  it('builds ord://<source>/<kind>/<id>/<path>', () => {
    expect(ordUrl({ source: 'imported', kind: 'songs', id: 'My Set' }, 'audio.mp3')).toBe(
      'ord://imported/songs/My%20Set/audio.mp3',
    );
    expect(ordUrl('skins', 'builtin:clean', 'hitcircle@2x.png')).toBe(
      'ord://builtin/skins/clean/hitcircle%402x.png',
    );
    expect(ordUrl('songs', 'lazer:a:b', 'x.osu')).toBe('ord://lazer/songs/a%3Ab/x.osu');
  });

  it('encodes the id and each path segment on its own', () => {
    expect(ordUrl('skins', 'imported:a/b #%', 'Fonts/x y#1?.png')).toBe(
      'ord://imported/skins/a%2Fb%20%23%25/Fonts/x%20y%231%3F.png',
    );
  });

  it('throws for an id without a known source', () => {
    expect(() => ordUrl('skins', 'clean', 'a.png')).toThrow(/library id/);
    expect(() => ordUrl('songs', 'library:x', 'a.png')).toThrow(/library id/);
  });
});

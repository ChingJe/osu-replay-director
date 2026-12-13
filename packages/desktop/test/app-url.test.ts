import { describe, expect, it } from 'vitest';
import {
  appPages,
  isAppUrl,
  isExternalLinkAllowed,
  parseDevServerUrl,
} from '../src/app/app-url.ts';

describe('appPages', () => {
  it('serves both pages from the app in production', () => {
    expect(appPages(null)).toEqual({
      main: 'ord://app/index.html',
      render: 'ord://app/export.html',
      stylePreview: 'ord://app/style-preview.html',
    });
  });

  it('serves both pages from the dev server in development', () => {
    const dev = new URL('http://127.0.0.1:5173/');
    expect(appPages(dev)).toEqual({
      main: 'http://127.0.0.1:5173/',
      render: 'http://127.0.0.1:5173/export.html',
      stylePreview: 'http://127.0.0.1:5173/style-preview.html',
    });
    for (const page of Object.values(appPages(null))) expect(isAppUrl(page, null)).toBe(true);
    for (const page of Object.values(appPages(dev))) expect(isAppUrl(page, dev)).toBe(true);
  });
});

describe('isAppUrl', () => {
  it('accepts only ord://app in production', () => {
    expect(isAppUrl('ord://app/index.html', null)).toBe(true);
    expect(isAppUrl('ord://app/', null)).toBe(true);
    for (const url of [
      'ord://library/songs/a/b',
      'ord://app.evil/',
      'file:///index.html',
      'https://example.com/',
      'http://127.0.0.1:5173/',
      'garbage',
    ]) {
      expect(isAppUrl(url, null)).toBe(false);
    }
  });

  it('accepts only the dev server origin in development', () => {
    const dev = new URL('http://127.0.0.1:5173/');
    expect(isAppUrl('http://127.0.0.1:5173/index.html', dev)).toBe(true);
    for (const url of [
      'http://127.0.0.1:5174/',
      'http://localhost:5173/',
      'https://127.0.0.1:5173/',
      'ord://app/index.html',
    ]) {
      expect(isAppUrl(url, dev)).toBe(false);
    }
  });
});

describe('parseDevServerUrl', () => {
  it('accepts loopback http URLs and nothing else', () => {
    expect(parseDevServerUrl(undefined)).toBeNull();
    expect(parseDevServerUrl('')).toBeNull();
    expect(parseDevServerUrl('http://127.0.0.1:5173/')?.origin).toBe('http://127.0.0.1:5173');
    expect(() => parseDevServerUrl('https://example.com/')).toThrow();
    expect(() => parseDevServerUrl('http://192.168.0.2:5173/')).toThrow();
    expect(() => parseDevServerUrl('not a url')).toThrow();
  });
});

describe('isExternalLinkAllowed', () => {
  it('allows only https', () => {
    expect(isExternalLinkAllowed('https://osu.ppy.sh/')).toBe(true);
    for (const url of [
      'http://osu.ppy.sh/',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'ord://app/',
      'smb://host/share',
      'x',
    ]) {
      expect(isExternalLinkAllowed(url)).toBe(false);
    }
  });
});

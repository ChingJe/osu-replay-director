/**
 * What the thumbnail's style is asked to draw: the pack of the design's style (a built-in one, an
 * installed one, or the default's when it is not installed), the values the thumbnail's data
 * gives it and the two pictures it may show, the template parameters filled from the same data,
 * and what the picture is a function of (so that the cache never gives one thing for another).
 */
import { afterEach, describe, expect, it } from 'vitest';
import {
  CLASSIC_THEME,
  FrameScope,
  newThumbnailDesign,
  thumbnailData,
  validateStylePack,
} from '@ord/core';
import type { InstalledStylePack, StylePackManifest, Value } from '@ord/core';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { stillRequestKey } from '../src/render/pack/still-pack.ts';
import { resolvedStyle, styleRequest } from '../src/thumbnail/style-layer.ts';
import type { ThumbnailPictures, ThumbnailScene } from '../src/thumbnail/render.ts';

const FACTS = {
  values: { player: 'Someone', title: 'A Title', mods: 'HDDT', pp: '300' },
  status: { rank: 1, topPlay: false, misses: 0, sliderBreaks: null },
};
const NO_PICTURES: ThumbnailPictures = { background: null, avatar: null, assets: new Map() };

/** A pack of a thumbnail with a template parameter filled with the thumbnail's tokens. */
function pack(): InstalledStylePack {
  const manifest = {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: 'example:thumbnail.line',
    type: 'thumbnail',
    name: 'Line',
    version: '1.0.0',
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 1280, height: 720, resize: 'scale' },
    place: { x: 0, y: 0 },
    params: [
      {
        key: 'line',
        kind: 'template',
        label: 'Line',
        default: '{player} - {title}',
        maxLength: 100,
        purpose: 'thumbnail',
      },
    ],
    root: [{ type: 'text', id: 'line', text: '{var(--line)}', x: 0, y: 0, size: 40 }],
  } as unknown as StylePackManifest;
  const checked = validateStylePack(JSON.parse(JSON.stringify(manifest)), []);
  if (!checked.ok) throw new Error(checked.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  return { sha256: 'a'.repeat(64), manifest: checked.pack.manifest, needs: [] };
}

function sceneOf(
  styleId: string,
  values: Record<string, string> = {},
  pictures: ThumbnailPictures = NO_PICTURES,
): ThumbnailScene {
  const facts = { ...FACTS, values: { ...FACTS.values, ...values } };
  return {
    design: { ...newThumbnailDesign(), styleId, options: {} },
    data: thumbnailData(facts, {}),
    pictures,
  };
}

const SIZE = { width: 1280, height: 720 };

afterEach(() => setInstalledPacks([]));

describe('the style of a thumbnail', () => {
  it('is the built-in Arc by default, drawn as a pack with no files of its own', () => {
    const request = styleRequest(sceneOf('builtin:thumbnail.arc'), SIZE)!;
    expect(request.pack.manifest.id).toBe('builtin:thumbnail.arc');
    expect(request.pack.sha256).toBeNull();
    // Its options are complete: the design's own were empty.
    expect(request.options).toMatchObject({ accent: 'accent' });
  });

  it('is an installed pack when the design names one, with its hash', () => {
    setInstalledPacks([pack()]);
    const request = styleRequest(sceneOf('example:thumbnail.line'), SIZE)!;
    expect(request.pack.manifest.id).toBe('example:thumbnail.line');
    expect(request.pack.sha256).toBe('a'.repeat(64));
    expect(resolvedStyle(sceneOf('example:thumbnail.line')).warning).toBeNull();
  });

  it('is the default when the pack is not installed, and says so', () => {
    const scene = sceneOf('example:thumbnail.line');
    expect(styleRequest(scene, SIZE)!.pack.manifest.id).toBe('builtin:thumbnail.arc');
    expect(resolvedStyle(scene)).toMatchObject({
      styleId: 'builtin:thumbnail.arc',
      warning: { problem: 'unknown', styleId: 'example:thumbnail.line' },
    });
  });

  it('draws nothing when it is hidden', () => {
    const scene = sceneOf('builtin:thumbnail.arc');
    expect(
      styleRequest({ ...scene, design: { ...scene.design, styleHidden: true } }, SIZE),
    ).toBeNull();
  });
});

describe('what the style reads', () => {
  it('is the thumbnail’s values, with no picture where there is none', () => {
    const request = styleRequest(sceneOf('builtin:thumbnail.arc'), SIZE)!;
    const scope = new FrameScope(new Map(), null);
    request.fill(scope);
    expect(scope.time).toBe(0);
    expect(scope.values.get('token.player')).toBe('Someone');
    expect(scope.values.get('status.top')).toBe('#1');
    expect(scope.values.get('play.modList')).toEqual([{ acronym: 'HD' }, { acronym: 'DT' }]);
    expect(scope.values.get('player.avatar')).toBeNull();
    expect(scope.values.get('beatmap.background')).toBeNull();
  });

  it('has the two pictures when the thumbnail has them', () => {
    const picture = {} as ImageBitmap;
    const request = styleRequest(
      sceneOf(
        'builtin:thumbnail.arc',
        {},
        { ...NO_PICTURES, avatar: picture, background: picture },
      ),
      SIZE,
    )!;
    const scope = new FrameScope(new Map(), null);
    request.fill(scope);
    expect(scope.values.get('player.avatar')).toEqual({
      kind: 'image',
      source: 'avatar',
      id: 'avatar',
    });
    expect(scope.values.get('beatmap.background')).toEqual({
      kind: 'image',
      source: 'beatmap',
      id: 'background',
    });
    // The pictures the pack asks for are the thumbnail's.
    expect(request.pictures.of({ kind: 'image', source: 'pack', id: 'x' }, 0)).toBeNull();
  });

  it('fills a template parameter with the same values the thumbnail’s own texts use', () => {
    setInstalledPacks([pack()]);
    const fill = (values: Record<string, string>): Value | undefined => {
      const request = styleRequest(sceneOf('example:thumbnail.line', values), SIZE)!;
      const scope = new FrameScope(new Map(), null);
      scope.params = new Map<string, Value>([['line', '{player} - {title}']]);
      request.fill(scope);
      return scope.params.get('line');
    };
    expect(fill({})).toBe('Someone - A Title');
    // What was typed in the Data tab is what the data says: it reaches the pack.
    expect(fill({ title: 'Typed' })).toBe('Someone - Typed');
    expect(fill({ player: '', title: '' })).toBe(' - ');
  });
});

describe('what a picture is a function of', () => {
  const key = (scene: ThumbnailScene, size = SIZE) => stillRequestKey(styleRequest(scene, size)!);

  it('is the data, the options, the theme, the pictures and the size, and nothing else', () => {
    const scene = sceneOf('builtin:thumbnail.arc');
    expect(key(scene)).toBe(key(sceneOf('builtin:thumbnail.arc')));
    expect(key(sceneOf('builtin:thumbnail.arc', { title: 'Other' }))).not.toBe(key(scene));
    expect(key({ ...scene, design: { ...scene.design, options: { accent: '#336699' } } })).not.toBe(
      key(scene),
    );
    expect(
      key({
        ...scene,
        design: { ...scene.design, theme: { ...CLASSIC_THEME, accent: '#00ff00' } },
      }),
    ).not.toBe(key(scene));
    expect(key(scene, { width: 1920, height: 1080 })).not.toBe(key(scene));
    const picture = {} as ImageBitmap;
    expect(key({ ...scene, pictures: { ...NO_PICTURES, background: picture } })).not.toBe(
      key(scene),
    );
    // The layers are not the style's: they do not change it.
    expect(key({ ...scene, design: { ...scene.design, layers: [] } })).toBe(key(scene));
  });

  it('knows a picture by what it is: the same one is the same, another is not', () => {
    const scene = sceneOf('builtin:thumbnail.arc');
    const a = {} as ImageBitmap;
    const b = {} as ImageBitmap;
    const withBackground = (picture: ImageBitmap) =>
      key({ ...scene, pictures: { ...NO_PICTURES, background: picture } });
    expect(withBackground(a)).toBe(withBackground(a));
    expect(withBackground(a)).not.toBe(withBackground(b));
  });
});

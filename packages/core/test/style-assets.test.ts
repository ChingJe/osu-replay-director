import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, jobAssetHashes, jobAssetTypes } from '@ord/core';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { layoutAssetHashes } from '../src/style-packs/style-assets.ts';
import { registryWithPacks } from '../src/styles/registry.ts';

const PICTURE = 'a'.repeat(64);
const VIDEO = 'b'.repeat(64);

/** A picture clip and a video clip that name `PICTURE` and `VIDEO`. */
function clipsWithMedia(): {
  styleId: string;
  options: Record<string, string | boolean | number>;
}[] {
  return [
    { styleId: 'builtin:image.plain', options: { file: PICTURE, fit: 'contain' } },
    { styleId: 'builtin:video.plain', options: { file: VIDEO, fit: 'contain', loop: true } },
  ];
}

describe('jobAssetTypes', () => {
  it('gives each file the kinds the options naming it accept, a picture first as a PNG', () => {
    const types = jobAssetTypes({ clips: clipsWithMedia() }, BUILTIN_STYLES);
    expect([...types.keys()].sort()).toEqual([PICTURE, VIDEO]);
    expect(types.get(PICTURE)![0]).toBe('png');
    expect(types.get(PICTURE)).toEqual(['png', 'jpeg', 'webp', 'gif']);
    expect(types.get(VIDEO)).toEqual(['mp4', 'webm', 'mov', 'mkv']);
  });

  it('names the same files as jobAssetHashes, and none for clips without media', () => {
    const clips = clipsWithMedia();
    expect([...jobAssetTypes({ clips }).keys()].sort()).toEqual(
      [...jobAssetHashes({ clips })].sort(),
    );
    expect(jobAssetTypes({ clips: [{ styleId: 'builtin:score.skin', options: {} }] }).size).toBe(0);
  });

  it('leaves only the kinds that every option naming a file accepts', () => {
    const clips = clipsWithMedia();
    // A video clip that names the picture's file: no kind suits both.
    clips.push({ styleId: 'builtin:video.plain', options: { file: PICTURE, fit: 'contain' } });
    expect(jobAssetTypes({ clips }).get(PICTURE)).toEqual([]);
  });
});

describe('the files the scenes name', () => {
  const FILE = 'c'.repeat(64);
  const choice = (picture: string) => ({
    styleId: 'example:results.plain',
    options: { picture },
  });
  const registry = (() => {
    const result = validateStylePack(scenePackManifest('results', { picture: true }), [
      'style.json',
    ]);
    if (!result.ok) throw new Error('the made-up pack of a card is not sound');
    return registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(result.pack.manifest, result.pack.needs, 'a'.repeat(64)),
    ]);
  })();

  it('are collected with the clips’, by the kinds their options accept', () => {
    const scenes = { results: [choice(FILE)] };
    expect(jobAssetTypes({ scenes }, registry).get(FILE)).toEqual(['png', 'jpeg', 'webp', 'gif']);
    expect([...jobAssetHashes({ scenes, clips: clipsWithMedia() }, registry)].sort()).toEqual([
      PICTURE,
      VIDEO,
      FILE,
    ]);
    expect(jobAssetHashes({ scenes: { results: [choice('')] } }, registry).size).toBe(0);
  });

  it('leave only the kinds a clip naming the same file accepts too', () => {
    const clips = clipsWithMedia();
    // The video clip's file takes video kinds, the card's option picture kinds: none suits both.
    const scenes = { results: [choice(VIDEO)] };
    expect(jobAssetTypes({ clips, scenes }, registry).get(VIDEO)).toEqual([]);
  });

  it('count a file named under a key the style does not have as one a preset may pack', () => {
    const scenes = { results: [{ styleId: 'example:results.plain', options: { later: FILE } }] };
    expect(layoutAssetHashes({ scenes }, registry)).toEqual(new Set([FILE]));
    expect(jobAssetHashes({ scenes }, registry).size).toBe(0);
  });
});

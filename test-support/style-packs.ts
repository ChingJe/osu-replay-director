/**
 * Style packs for the tests, made in code: the example packs of the format (the
 * application's own health bar with the avatar, and `style.json` files under
 * `packages/core/test/fixtures/style-packs`; all in the `example` namespace) as `.ordstyle`
 * archives, and a pack with a picture and a font. No picture or font of anyone else's.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { HEALTH_AVATAR } from '../packages/core/src/style-packs/builtin/health-avatar.ts';
import { makeZip } from './archives.ts';
import type { ZipEntry } from './archives.ts';
import { solidPng } from './images.ts';

export type Manifest = Record<string, unknown> & { id: string };

/** The names of the example packs. */
export type ExampleName = 'health-avatar' | 'combo-pop' | 'hit-error-game' | 'follow-board';

/** An example pack's manifest, moved out of the application's own namespace. */
export function exampleManifest(name: ExampleName, version?: string): Manifest {
  const json =
    name === 'health-avatar'
      ? (structuredClone(HEALTH_AVATAR) as unknown as Manifest)
      : (JSON.parse(
          readFileSync(
            fileURLToPath(
              new URL(`../packages/core/test/fixtures/style-packs/${name}.json`, import.meta.url),
            ),
            'utf8',
          ),
        ) as Manifest);
  json.id = json.id.replace(/^builtin:/, 'example:');
  if (version !== undefined) json.version = version;
  return json;
}

/** The `.ordstyle` bytes of `manifest` with `files` (entries other than `style.json`). */
export function stylePackZip(
  manifest: unknown,
  files: readonly ZipEntry[] = [],
  json: string = JSON.stringify(manifest, null, 2),
): Buffer {
  return makeZip([{ name: 'style.json', data: json, deflate: true }, ...files]);
}

/** The text of a `style.json` of `manifest`, `bytes` long by white space that packs badly. */
export function paddedStyleJson(manifest: unknown, bytes: number): string {
  const json = JSON.stringify(manifest);
  let seed = 1;
  const space = Array.from({ length: bytes - Buffer.byteLength(json) }, () => {
    seed = (seed * 48271) % 2147483647;
    return seed % 7 < 3 ? '\n' : ' ';
  });
  return json + space.join('');
}

/** A plain-colour picture of the pack. */
export function packPicture(side = 8): Uint8Array {
  return solidPng(side, side, [200, 40, 40, 255]);
}

/** The first bytes of a font of each kind, followed by filler: the installer checks only these. */
export function fakeFont(kind: 'woff2' | 'ttf' | 'otf'): Uint8Array {
  const magic = kind === 'woff2' ? 'wOF2' : kind === 'otf' ? 'OTTO' : '\u0000\u0001\u0000\u0000';
  return Uint8Array.from([...magic].map((c) => c.charCodeAt(0)).concat(new Array(60).fill(0)));
}

/**
 * A pack with one picture (a nine-slice frame used by an image node and by an image parameter)
 * and one font (used by a text node), to try the files of a pack.
 */
export function framedPack(): { manifest: Manifest; files: ZipEntry[] } {
  const manifest: Manifest = {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: 'example:score.framed',
    type: 'score',
    name: 'Framed score',
    version: '1.0.0',
    author: 'example',
    license: 'CC0-1.0',
    box: { width: 300, height: 90, resize: 'scale' },
    place: { x: 10, y: 10 },
    assets: { frame: { file: 'images/frame.png', slice: [2, 2, 2, 2] } },
    fonts: {
      headline: {
        file: 'fonts/headline.woff2',
        family: 'Test Display',
        weight: 700,
        license: 'OFL-1.1',
      },
    },
    root: [
      { type: 'image', src: 'frame', x: 0, y: 0, width: 300, height: 90 },
      {
        type: 'text',
        text: '{thousands(score)}',
        x: 150,
        y: 45,
        align: 'center',
        font: 'headline',
        size: 40,
      },
    ],
  };
  return {
    manifest,
    files: [
      { name: 'images/frame.png', data: packPicture() },
      { name: 'fonts/headline.woff2', data: fakeFont('woff2') },
    ],
  };
}

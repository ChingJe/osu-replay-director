/** The thumbnail and the text an export saves beside its video, made from the project's thumbnail. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newElement, newThumbnailDesign, validateStylePack } from '@ord/core';
import type { InstalledStylePack, ThumbnailDesign, ThumbnailElement } from '@ord/core';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import type { SourceData } from '../src/thumbnail/source-data.ts';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';
import type { YoutubeFilesSource } from '../src/thumbnail/youtube-files.ts';

const PNG = new Uint8Array([1, 2]);
const thumbnailPng = vi.hoisted(() => vi.fn());
vi.mock('../src/thumbnail/export-png.ts', () => ({ thumbnailPng }));
vi.mock('../src/thumbnail/fonts.ts', () => ({ loadThumbnailFonts: async () => {} }));
const fetchImageBitmap = vi.hoisted(() => vi.fn());
vi.mock('../src/fetch-image.ts', () => ({ fetchImageBitmap }));

const { youtubeFilesOf } = await import('../src/thumbnail/youtube-files.ts');
const { ThumbnailStyleUndrawn } = await import('../src/thumbnail/style-layer.ts');

const DATA: SourceData = {
  facts: {
    values: { player: 'Ann', title: 'Song', pp: '500' },
    status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
  },
  backgroundUrl: 'ord://background',
  avatarUrl: null,
  label: 'Ann — Song',
};
const TEMPLATES = { title: '{player} | {title}', description: '{?{pp}pp?} by {player}' };
const LACKING =
  'The thumbnail’s data could not be read: the thumbnail and the text lack its values.';

function packOf(id: string, node: object): InstalledStylePack {
  const checked = validateStylePack(
    {
      format: 'osu-replay-director/style',
      formatVersion: 1,
      id,
      type: 'thumbnail',
      name: 'One node',
      version: '1.0.0',
      author: 'example',
      license: 'CC0-1.0',
      box: { width: 1280, height: 720, resize: 'scale' },
      place: { x: 0, y: 0 },
      root: [{ id: 'node', x: 0, y: 0, ...node }],
    },
    [],
  );
  if (!checked.ok) throw new Error(checked.errors.map((e) => `${e.path}: ${e.message}`).join('; '));
  return { sha256: id, manifest: checked.pack.manifest, needs: [] };
}

function filesOf(projectData: () => Promise<SourceData>, design = newThumbnailDesign()) {
  const source = {
    design: () => design,
    save: vi.fn(async (draw: (kept: Readonly<ThumbnailDesign>) => Promise<unknown>) =>
      draw(design),
    ) as unknown as YoutubeFilesSource['save'] & ReturnType<typeof vi.fn>,
    templates: () => TEMPLATES,
    projectData: vi.fn(projectData),
    retry: vi.fn(),
  };
  return { source, files: youtubeFilesOf(source) };
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  thumbnailPng.mockReset().mockResolvedValue(PNG);
  fetchImageBitmap.mockReset().mockResolvedValue({ width: 1280, height: 720, close: () => {} });
});

describe('the files beside a video', () => {
  it('are the thumbnail at 1280 × 720 and the text, with the values typed in for this video', async () => {
    const design = { ...newThumbnailDesign(), fields: { pp: { kind: 'manual', value: '727' } } };
    const { files } = filesOf(async () => DATA, design as never);
    expect(await files.read(false)).toBeNull();
    expect(await files.make()).toEqual({
      files: { png: PNG, text: 'Ann | Song\n\n727pp by Ann\n' },
      warning: null,
    });
    const [scene, size] = thumbnailPng.mock.calls[0]! as [ThumbnailScene, object];
    expect(size).toEqual({ width: 1280, height: 720 });
    expect(scene.data.values.pp).toBe('727');
    expect(scene.pictures.background).not.toBeNull();
  });

  it('are drawn from the design that is saved, and are not made when it is not', async () => {
    const { files, source } = filesOf(async () => DATA);
    const saved = { ...newThumbnailDesign(), styleHidden: true };
    source.save.mockImplementationOnce(async (draw: (kept: object) => Promise<unknown>) =>
      draw(saved),
    );
    expect(await files.make()).not.toBeNull();
    expect((thumbnailPng.mock.calls[0]![0] as ThumbnailScene).design).toBe(saved);
    source.save.mockResolvedValueOnce(null);
    expect(await files.make()).toBeNull();
    expect(thumbnailPng).toHaveBeenCalledTimes(1);
  });

  it('read once, until asked to again', async () => {
    const { files, source } = filesOf(async () => DATA);
    await files.read(false);
    await files.read(false);
    await files.make();
    expect(source.projectData).toHaveBeenCalledTimes(1);
    expect(source.retry).not.toHaveBeenCalled();
    await files.read(true);
    expect(source.projectData).toHaveBeenCalledTimes(2);
    expect(source.retry).toHaveBeenCalledTimes(1);
  });

  it('are made with what is known when the play’s data could not be, and say so', async () => {
    const { files } = filesOf(async () => ({ ...DATA, partial: true }));
    expect(await files.read(false)).toBe('values');
    const made = (await files.make())!;
    expect(made.files!.text).toMatch(/^Ann \| Song\n/);
    expect(made.warning).toBe(LACKING);
  });

  it('are made without any value when nothing could be read', async () => {
    const { files } = filesOf(async () => {
      throw new Error('gone');
    });
    expect(await files.read(false)).toBe('values');
    expect(await files.make()).toMatchObject({ files: { png: PNG }, warning: LACKING });
  });

  it('lack something too when a picture cannot be read', async () => {
    fetchImageBitmap.mockRejectedValue(new Error('gone'));
    const { files } = filesOf(async () => DATA);
    expect(await files.read(false)).toBe('pictures');
    expect(await files.make()).toEqual({
      files: { png: PNG, text: 'Ann | Song\n\n500pp by Ann\n' },
      warning: 'A picture of the thumbnail could not be read: the thumbnail was drawn without it.',
    });
    fetchImageBitmap.mockResolvedValue({ width: 1280, height: 720, close: () => {} });
    expect(await files.read(true)).toBeNull();
  });

  describe('and a picture that cannot be read', () => {
    const AVATAR = 'ord://avatar';
    const FILE = { sha256: 'c'.repeat(64), type: 'png' as const, name: 'c.png' };
    const image = (source: 'avatar' | typeof FILE, hidden = false) =>
      ({ ...newElement('image', 'one', 'One'), source, hidden }) as ThumbnailElement;
    const base = newThumbnailDesign();
    const bare = { ...base, styleHidden: true };
    const faces = { ...base, styleId: 'example:thumbnail.face' };
    const texts = { ...base, styleId: 'example:thumbnail.text' };
    const own = { avatar: { asset: null } } as unknown as NonNullable<ThumbnailDesign['player']>;

    beforeEach(() =>
      setInstalledPacks([
        packOf(faces.styleId, { type: 'image', src: 'player.avatar', width: 9, height: 9 }),
        packOf(texts.styleId, { type: 'text', text: 'Hi', size: 40 }),
      ]),
    );
    afterEach(() => setInstalledPacks([]));

    async function whole(lost: string, design: ThumbnailDesign): Promise<boolean> {
      fetchImageBitmap.mockImplementation(async (url: string) => {
        if (url.includes(lost)) throw new Error('gone');
        return { close: () => {} };
      });
      const { files } = filesOf(async () => ({ ...DATA, avatarUrl: AVATAR }), design);
      return (await files.read(false)) === null;
    }

    it.each<[string, string, ThumbnailDesign, boolean]>([
      ['the background of a style that shows it', 'background', base, false],
      ['the background of a style that does not', 'background', texts, true],
      ['the background of a hidden style', 'background', bare, true],
      ['the avatar of a style that shows it', 'avatar', faces, false],
      ['the avatar of a style that does not', 'avatar', texts, true],
      ['the avatar of a layer', 'avatar', { ...bare, layers: [image('avatar')] }, false],
      [
        'the avatar of a hidden layer',
        'avatar',
        { ...bare, layers: [image('avatar', true)] },
        true,
      ],
      [
        'the avatar the user replaced',
        'avatar',
        { ...bare, layers: [image('avatar')], player: own },
        true,
      ],
      ['a file of a layer', FILE.sha256, { ...bare, layers: [image(FILE)] }, false],
      ['a file of a hidden layer', FILE.sha256, { ...bare, layers: [image(FILE, true)] }, true],
    ])('%s', async (_, lost, design, expected) => {
      expect(await whole(lost, design)).toBe(expected);
    });
  });

  it('are not waited for any longer once the dialog is closed', async () => {
    const { files } = filesOf(() => new Promise(() => {}));
    const made = files.make();
    files.dispose();
    expect(await made).toBeNull();
    expect(thumbnailPng).not.toHaveBeenCalled();
  });

  it('say why when the style draws nothing of itself', async () => {
    thumbnailPng.mockRejectedValue(new ThumbnailStyleUndrawn('Plain card', 'it draws too much'));
    const { files } = filesOf(async () => DATA);
    expect((await files.make())!.warning).toBe(
      'The thumbnail could not be drawn (it draws too much): only the text was saved beside the video.',
    );
  });

  it('are the text alone when the thumbnail cannot be drawn', async () => {
    thumbnailPng.mockRejectedValue(new Error('no style'));
    const { files } = filesOf(async () => DATA);
    expect(await files.make()).toEqual({
      files: { png: null, text: 'Ann | Song\n\n500pp by Ann\n' },
      warning: 'The thumbnail could not be drawn: only the text was saved beside the video.',
    });
    fetchImageBitmap.mockRejectedValue(new Error('gone'));
    expect((await filesOf(async () => DATA).files.make())!.warning).toBe(
      'The thumbnail could not be drawn: only the text was saved beside the video.',
    );
    const lacking = filesOf(async () => ({ ...DATA, partial: true }));
    expect((await lacking.files.make())!.warning).toBe(
      'The thumbnail could not be drawn: only the text was saved beside the video. The thumbnail’s data could not be read: the text lacks its values.',
    );
  });
});

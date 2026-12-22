/** The thumbnail and the text an export saves beside its video, made from the project's thumbnail. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newThumbnailDesign } from '@ord/core';
import type { SourceData } from '../src/thumbnail/source-data.ts';
import type { ThumbnailScene } from '../src/thumbnail/render.ts';

const PNG = new Uint8Array([1, 2]);
const thumbnailPng = vi.hoisted(() => vi.fn());
vi.mock('../src/thumbnail/export-png.ts', () => ({ thumbnailPng }));
vi.mock('../src/thumbnail/fonts.ts', () => ({ loadThumbnailFonts: async () => {} }));
const fetchImageBitmap = vi.hoisted(() => vi.fn());
vi.mock('../src/fetch-image.ts', () => ({ fetchImageBitmap }));

const { youtubeFilesOf } = await import('../src/thumbnail/youtube-files.ts');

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

function filesOf(projectData: () => Promise<SourceData>, design = newThumbnailDesign()) {
  const source = {
    design: () => design,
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
  fetchImageBitmap.mockReset().mockResolvedValue({ close: () => {} });
});

describe('the files beside a video', () => {
  it('are the thumbnail at 1280 × 720 and the text, with the values typed in for this video', async () => {
    const design = { ...newThumbnailDesign(), fields: { pp: { kind: 'manual', value: '727' } } };
    const { files } = filesOf(async () => DATA, design as never);
    expect(await files.read(false)).toBe(true);
    expect(await files.make()).toEqual({
      files: { png: PNG, text: 'Ann | Song\n\n727pp by Ann\n' },
      warning: null,
    });
    const [scene, size] = thumbnailPng.mock.calls[0]! as [ThumbnailScene, object];
    expect(size).toEqual({ width: 1280, height: 720 });
    expect(scene.data.values.pp).toBe('727');
    expect(scene.pictures.background).not.toBeNull();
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
    expect(await files.read(false)).toBe(false);
    const made = (await files.make())!;
    expect(made.files!.text).toMatch(/^Ann \| Song\n/);
    expect(made.warning).toBe(LACKING);
  });

  it('are made without any value when nothing could be read', async () => {
    const { files } = filesOf(async () => {
      throw new Error('gone');
    });
    expect(await files.read(false)).toBe(false);
    expect(await files.make()).toMatchObject({ files: { png: PNG }, warning: LACKING });
  });

  it('lack something too when a picture cannot be read', async () => {
    fetchImageBitmap.mockRejectedValue(new Error('gone'));
    const { files } = filesOf(async () => DATA);
    expect(await files.read(false)).toBe(false);
    fetchImageBitmap.mockResolvedValue({ close: () => {} });
    expect(await files.read(true)).toBe(true);
  });

  it('are not waited for any longer once the dialog is closed', async () => {
    const { files } = filesOf(() => new Promise(() => {}));
    const made = files.make();
    files.dispose();
    expect(await made).toBeNull();
    expect(thumbnailPng).not.toHaveBeenCalled();
  });

  it('are the text alone when the thumbnail cannot be drawn', async () => {
    thumbnailPng.mockRejectedValue(new Error('no style'));
    const { files } = filesOf(async () => DATA);
    expect(await files.make()).toEqual({
      files: { png: null, text: 'Ann | Song\n\n500pp by Ann\n' },
      warning: 'The thumbnail could not be drawn: only the text was saved beside the video.',
    });
    const lacking = filesOf(async () => ({ ...DATA, partial: true }));
    expect((await lacking.files.make())!.warning).toBe(
      'The thumbnail could not be drawn: only the text was saved beside the video. The thumbnail’s data could not be read: the text lacks its values.',
    );
  });
});

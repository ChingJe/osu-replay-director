import { THUMBNAIL_SIZES, thumbnailData, youtubeFileText, youtubeText } from '@ord/core';
import type { BoardQuery, QueuedYoutube, ThumbnailDesign, YoutubeTemplates } from '@ord/core';
import type { ThumbnailLack, YoutubeFilesMaker } from '../export-ui/youtube-row.ts';
import { thumbnailPng } from './export-png.ts';
import { loadThumbnailFonts } from './fonts.ts';
import { ThumbnailStyleUndrawn } from './style-layer.ts';
import { NO_FACTS } from './source-data.ts';
import type { SourceData } from './source-data.ts';
import { DATA_UNREAD, PICTURE_UNREAD, ThumbnailSources } from './thumbnail-sources.ts';

const LACKING: Readonly<Record<ThumbnailLack, string>> = {
  values: `${DATA_UNREAD} the thumbnail and the text lack its values.`,
  pictures: PICTURE_UNREAD,
};
const TEXT_LACKING = `${DATA_UNREAD} the text lacks its values.`;

function undrawn(error: unknown): string {
  const why = error instanceof ThumbnailStyleUndrawn ? ` (${error.reason})` : '';
  return `The thumbnail could not be drawn${why}: only the text was saved beside the video.`;
}

export interface YoutubeFilesSource {
  design(): Readonly<ThumbnailDesign>;
  /** Has `draw` make the files of the design they are drawn from; null when the user does not export after all. */
  save<T>(draw: (design: Readonly<ThumbnailDesign>) => Promise<T>): Promise<T | null>;
  templates(): Readonly<YoutubeTemplates>;
  projectData(query: Readonly<BoardQuery>): Promise<SourceData>;
  /** Data that could not be made is made again when it is next asked for. */
  retry(): void;
}

export function youtubeFilesOf(source: YoutubeFilesSource): YoutubeFilesMaker {
  let sources: ThumbnailSources | null = null;
  const reading = (design: Readonly<ThumbnailDesign>): ThumbnailSources => {
    sources ??= new ThumbnailSources({
      projectData: (query) => source.projectData(query),
      // The dialog tells of it.
      toast: () => {},
      changed: () => {},
    });
    sources.follow(design);
    return sources;
  };
  const forget = (): void => {
    sources?.dispose();
    sources = null;
  };
  const ended = new AbortController();
  const disposed = new Promise<void>((resolve) =>
    ended.signal.addEventListener('abort', () => resolve()),
  );
  return {
    async read(again) {
      if (again) {
        forget();
        source.retry();
      }
      const read = reading(source.design());
      await read.ready();
      return read.lacking;
    },
    make: () =>
      source.save(async (design): Promise<QueuedYoutube | null> => {
        if (ended.signal.aborted) return null;
        const templates = source.templates();
        const read = reading(design);
        await Promise.race([read.ready(), disposed]);
        if (ended.signal.aborted) return null;
        const facts = read.data?.facts ?? NO_FACTS;
        const data = thumbnailData(facts, design.fields, design.player);
        const text = youtubeFileText(youtubeText(templates, data.values));
        const { lacking } = read;
        try {
          await Promise.race([loadThumbnailFonts(), disposed]);
          if (ended.signal.aborted) return null;
          const scene = { design, data, pictures: read.pictures() };
          const png = await thumbnailPng(scene, THUMBNAIL_SIZES[0]);
          return { files: { png, text }, warning: lacking && LACKING[lacking] };
        } catch (error) {
          if (ended.signal.aborted) return null;
          console.error('The thumbnail beside the video could not be drawn:', error);
          const told = undrawn(error);
          return {
            files: { png: null, text },
            warning: lacking === 'values' ? `${told} ${TEXT_LACKING}` : told,
          };
        }
      }),
    dispose() {
      ended.abort();
      forget();
    },
  };
}

import { THUMBNAIL_SIZES, thumbnailData, youtubeFileText, youtubeText } from '@ord/core';
import type { BoardQuery, QueuedYoutube, ThumbnailDesign, YoutubeTemplates } from '@ord/core';
import type { ThumbnailLack, YoutubeFilesMaker } from '../export-ui/youtube-row.ts';
import { thumbnailPng } from './export-png.ts';
import { loadThumbnailFonts } from './fonts.ts';
import { NO_FACTS } from './source-data.ts';
import type { SourceData } from './source-data.ts';
import { ThumbnailSources } from './thumbnail-sources.ts';

const UNREAD = 'The thumbnail’s data could not be read:';
const LACKING: Readonly<Record<ThumbnailLack, string>> = {
  values: `${UNREAD} the thumbnail and the text lack its values.`,
  pictures: 'A picture of the thumbnail could not be read: the thumbnail was drawn without it.',
};
const TEXT_LACKING = `${UNREAD} the text lacks its values.`;
const UNDRAWN = 'The thumbnail could not be drawn: only the text was saved beside the video.';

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
          return {
            files: { png: null, text },
            warning: lacking === 'values' ? `${UNDRAWN} ${TEXT_LACKING}` : UNDRAWN,
          };
        }
      }),
    dispose() {
      ended.abort();
      forget();
    },
  };
}

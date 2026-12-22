/** The thumbnail and the YouTube text of a project as the files an export saves beside its video. */

import { THUMBNAIL_SIZES, thumbnailData, youtubeFileText, youtubeText } from '@ord/core';
import type { BoardQuery, QueuedYoutube, ThumbnailDesign, YoutubeTemplates } from '@ord/core';
import type { YoutubeFilesMaker } from '../export-ui/youtube-row.ts';
import { thumbnailPng } from './export-png.ts';
import { loadThumbnailFonts } from './fonts.ts';
import { NO_FACTS } from './source-data.ts';
import type { SourceData } from './source-data.ts';
import { ThumbnailSources } from './thumbnail-sources.ts';

const LACKING =
  'The thumbnail’s data could not be read: the thumbnail and the text lack its values.';
const UNDRAWN = 'The thumbnail could not be drawn: the thumbnail and the text were not saved.';

export interface YoutubeFilesSource {
  design(): Readonly<ThumbnailDesign>;
  templates(): Readonly<YoutubeTemplates>;
  projectData(query: Readonly<BoardQuery>): Promise<SourceData>;
  /** Data that could not be made is made again when it is next asked for. */
  retry(): void;
}

export function youtubeFilesOf(source: YoutubeFilesSource): YoutubeFilesMaker {
  let sources: ThumbnailSources | null = null;
  /** Reads what `design` shows and is not read yet. */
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
      return read.complete;
    },
    async make(): Promise<QueuedYoutube | null> {
      const design = source.design();
      const templates = source.templates();
      const read = reading(design);
      try {
        await Promise.race([Promise.all([loadThumbnailFonts(), read.ready()]), disposed]);
        if (ended.signal.aborted) return null;
        const facts = read.data?.facts ?? NO_FACTS;
        const data = thumbnailData(facts, design.fields, design.player);
        const scene = { design, data, pictures: read.pictures() };
        const png = await thumbnailPng(scene, THUMBNAIL_SIZES[0]);
        return {
          files: { png, text: youtubeFileText(youtubeText(templates, data.values)) },
          warning: read.complete ? null : LACKING,
        };
      } catch (error) {
        console.error('The thumbnail beside the video could not be made:', error);
        return { files: null, warning: UNDRAWN };
      }
    },
    dispose() {
      ended.abort();
      forget();
    },
  };
}

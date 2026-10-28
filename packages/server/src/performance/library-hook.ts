/**
 * Connects the library to the computed star ratings and pp: the service computes from the
 * library's own lists, and the lists the library hands out carry the computed values.
 */
import type { LibraryService } from '../library/library.ts';
import type { PerformanceService } from './service.ts';

/** The library with the computed values added to its lists; the library itself without a service. */
export function withPerformance(
  library: LibraryService,
  performance: PerformanceService | null,
): LibraryService {
  if (performance === null) return library;
  performance.attach({
    listBeatmapSets: () => library.listBeatmapSets(),
    listReplays: () => library.listReplays(),
  });
  return {
    ...library,
    listBeatmapSets: async () => performance.annotateBeatmapSets(await library.listBeatmapSets()),
    listReplays: async (beatmapMd5) =>
      performance.annotateReplays(await library.listReplays(beatmapMd5)),
  };
}

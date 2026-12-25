// The service computes from the library's own lists; the lists the library hands out carry the
// computed values.
import type { LibraryService } from '../library/library.ts';
import type { PerformanceService } from './service.ts';

export function withPerformance(
  library: LibraryService,
  performance: PerformanceService,
): LibraryService {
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

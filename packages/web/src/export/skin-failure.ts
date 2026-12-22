import { ExportFailure } from './export-failure.ts';

/** The failure for a skin of the video that could not be loaded, by its name in the library. */
export function skinFailure(
  names: ReadonlyMap<string, string> | undefined,
  skinId: string,
): ExportFailure {
  const name = names?.get(skinId) ?? '';
  const skin = name === '' ? 'A skin of this video' : `The skin “${name}”`;
  return new ExportFailure(
    `${skin} could not be loaded, so the video was not made. Choose another skin for its clips, then export again.`,
  );
}

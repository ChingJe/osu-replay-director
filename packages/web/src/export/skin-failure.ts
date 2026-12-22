import { ExportFailure } from './export-failure.ts';

export function skinFailure(
  names: ReadonlyMap<string, string> | undefined,
  skinId: string,
  cause: unknown,
): ExportFailure {
  const name = names?.get(skinId) ?? '';
  const skin = name === '' ? 'A skin of this video' : `The skin “${name}”`;
  return new ExportFailure(
    `${skin} could not be loaded, so the video was not made. Choose another skin for its clips, then export again.`,
    { cause },
  );
}

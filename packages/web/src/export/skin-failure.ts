import { ExportFailure } from './export-failure.ts';

export function skinFailure(
  names: ReadonlyMap<string, string> | undefined,
  skinId: string,
  cause: unknown,
  told: (message: string) => string = (message) => message,
): ExportFailure {
  const name = names?.get(skinId) ?? '';
  const skin = name === '' ? 'A skin of this video' : `The skin “${name}”`;
  return new ExportFailure(
    told(
      `${skin} could not be loaded, so the video was not made. Choose another skin for its clips, then export again.`,
    ),
    { cause },
  );
}

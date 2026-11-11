/**
 * The channels of the media files of the library over IPC. For now one: the page saves the
 * waveform peaks of a window of a sound track it decoded (`media.savePeaks`), which the main
 * process keeps in the cache folder and serves back as `ord://media-peaks/<key>/<track>`, so that
 * a project opened again shows the waveform without decoding the sound again.
 */

export interface MediaChannels {
  /**
   * Keeps the peaks of window `window` of sound track `stream` of the library file `key`
   * (`PEAKS_PER_WINDOW` of them). BAD_REQUEST for a window the track does not have or peaks of
   * another length; NOT_FOUND when the file or track is not there.
   */
  'media.savePeaks': {
    request: { key: string; stream: number; window: number; peaks: Float32Array };
    response: null;
  };
}

/** The names of {@link MediaChannels}; `IPC_CHANNELS` includes them. */
export const MEDIA_IPC_CHANNELS = [
  'media.savePeaks',
] as const satisfies readonly (keyof MediaChannels)[];

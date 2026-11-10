/**
 * What the user's ffmpeg can do for converting media, as far as the application needs to know:
 * which filters and encoders it has, whether it opens HEIC pictures, and where its ffprobe is.
 * Found by asking the program (see the server's ffmpeg lookup); `judgeMedia` takes it as given.
 */

export interface FfmpegMediaSupport {
  /** The filters of the conversions: HDR tone mapping (`zscale`, `tonemap`), deinterlacing, mixing. */
  filters: {
    zscale: boolean;
    tonemap: boolean;
    bwdif: boolean;
    amix: boolean;
  };
  /** The encoders of the converted files (the hardware encoders are in `FfmpegInfo.encoders`). */
  encoders: {
    libx264: boolean;
    libopenh264: boolean;
    aac: boolean;
  };
  /** Whether it opens HEIC pictures made of tiles (ffmpeg 7.1 and later). */
  heic: boolean;
  /** The ffprobe program in the same folder as ffmpeg; null when there is none. */
  ffprobe: string | null;
}

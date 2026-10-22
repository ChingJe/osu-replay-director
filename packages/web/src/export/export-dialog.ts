/**
 * The export dialog (from the player's "Export video…", Ctrl+E): the export defaults with this
 * job's overrides (encoder, size, frame rate, quality, motion blur, loudness, folder, name), the
 * file name preview, the video's length (with intro, outro and transitions) and the estimated
 * render time; "Export" queues the job (`export.enqueue`) and "Save job file…" writes it as JSON
 * for the command line. The queue panel (`queue-panel.ts`) then shows its progress.
 */

import {
  AAC_BITRATES,
  clockRate,
  FRAME_RATES,
  MAX_TEMPLATE_LENGTH,
  MOTION_BLUR_LIMITS,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
  formatFileName,
  videoBitrate,
} from '@ord/core';
import type {
  BeatmapSetInfo,
  ExportJob,
  FfmpegInfo,
  FfmpegVideoEncoder,
  FileNameValues,
  QualityPreset,
  ReplayInfo,
} from '@ord/core';
import { el } from '../dom.ts';
import { call } from '../library/ipc.ts';
import { describeError } from '../shell/messages.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { showToast } from '../ui/toast.ts';
import { fileNameValues } from './job-names.ts';
import { videoSummary } from './video-summary.ts';
import type { PlayEstimate } from './video-summary.ts';

const QUALITY_LABELS: Readonly<Record<QualityPreset, string>> = Object.freeze({
  draft: 'Draft',
  balanced: 'Balanced',
  high: 'High',
  archive: 'Archive',
});

/** What the dialog shows when the library cannot name the video yet. */
const PLACEHOLDER_VALUES: FileNameValues = Object.freeze({
  player: 'player',
  artist: 'artist',
  title: 'title',
  diff: 'difficulty',
  mods: 'NM',
  acc: '100.00',
  pp: '',
  date: '2000-01-01',
});

function row(label: string, ...controls: Node[]): HTMLElement {
  return el('div', { class: 'export-row' }, [
    el('span', { class: 'export-row__label', text: label }),
    el('div', { class: 'export-row__control' }, controls),
  ]);
}

/** The encoders of this ffmpeg the dialog offers: those that work or may (not tried yet). */
function usableEncoders(info: FfmpegInfo | null): FfmpegVideoEncoder[] {
  if (!info?.found) return [];
  return info.encoders
    .filter((support) => support.state === 'available' || support.state === 'untested')
    .map((support) => support.encoder);
}

/** What the library tells of the job's play, for the file name preview. */
async function libraryLists(
  job: ExportJob,
): Promise<{ sets: BeatmapSetInfo[]; replays: ReplayInfo[] }> {
  const [sets, replays] = await Promise.all([
    call('library.listBeatmapSets', {}),
    job.source.kind === 'replay'
      ? call('library.listReplays', { beatmapMd5: job.source.beatmap.md5 })
      : Promise.resolve([]),
  ]);
  return { sets, replays };
}

/** The play's length and clock rate from the library's lists; null when it is not listed. */
function playEstimate(
  job: ExportJob,
  sets: readonly BeatmapSetInfo[],
  replays: readonly ReplayInfo[],
): PlayEstimate | null {
  const { source } = job;
  const difficulty = sets
    .find((set) => set.id === source.beatmap.setId || set.alsoIn?.includes(source.beatmap.setId))
    ?.difficulties.find((candidate) => candidate.md5 === source.beatmap.md5);
  if (!difficulty) return null;
  const mods =
    source.kind === 'auto'
      ? source.mods
      : replays.find((replay) => replay.id === source.replayId)?.mods;
  return mods ? { lengthMs: difficulty.lengthMs, clockRate: clockRate(mods) } : null;
}

/** Saves `job` as a JSON file through the browser's download (a save dialog in the app). */
function saveJobFile(job: ExportJob, name: string): void {
  const blob = new Blob([`${JSON.stringify(job, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { attrs: { href: url, download: `${name}.json` } });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Opens the dialog for `job` (from `buildExportJob`); resolves when it closes. */
export function openExportDialog(job: ExportJob): Promise<void> {
  return new Promise((resolve) => {
    const draft: ExportJob = structuredClone(job);
    let values: FileNameValues | null = null;
    let play: PlayEstimate | null = null;
    let ffmpeg: FfmpegInfo | null = null;
    let busy = false;

    const parts = openDialog({
      title: 'Export video',
      name: 'export',
      size: 'md',
      onClose: () => resolve(),
    });

    // ---- Encoder ----
    let codecChoice = draft.video.encoder.kind === 'webcodecs' ? draft.video.encoder.codec : 'h264';
    const encoderKind = new Segmented<'webcodecs' | 'ffmpeg'>({
      label: 'Encoder',
      name: 'export-encoder',
      options: [
        { value: 'webcodecs', label: 'Built-in' },
        { value: 'ffmpeg', label: 'ffmpeg' },
      ],
      value: draft.video.encoder.kind,
      onChange: (kind) => {
        if (kind === 'webcodecs') {
          draft.video.encoder = { kind, codec: codecChoice };
        } else {
          draft.video.encoder = {
            kind,
            encoder: ffmpegEncoder.value,
            audioBitrate: Number(aacBitrate.value) as (typeof AAC_BITRATES)[number],
          };
        }
        update();
      },
    });
    const codec = new Segmented<'h264' | 'av1'>({
      label: 'Codec',
      name: 'export-codec',
      options: [
        { value: 'h264', label: 'H.264' },
        { value: 'av1', label: 'AV1' },
      ],
      value: codecChoice,
      onChange: (value) => {
        codecChoice = value;
        draft.video.encoder = { kind: 'webcodecs', codec: value };
        update();
      },
    });
    const initialFfmpeg = draft.video.encoder.kind === 'ffmpeg' ? draft.video.encoder : null;
    const ffmpegEncoder = new Select<FfmpegVideoEncoder>({
      label: 'ffmpeg encoder',
      name: 'export-ffmpeg-encoder',
      options: [
        { value: initialFfmpeg?.encoder ?? 'libx264', label: initialFfmpeg?.encoder ?? 'libx264' },
      ],
      value: initialFfmpeg?.encoder ?? 'libx264',
      onChange: (encoder) => {
        if (draft.video.encoder.kind === 'ffmpeg') draft.video.encoder.encoder = encoder;
        update();
      },
    });
    const aacBitrate = new Select<string>({
      label: 'Audio bitrate',
      name: 'export-aac-bitrate',
      options: AAC_BITRATES.map((bits) => ({
        value: String(bits),
        label: `AAC ${bits / 1000} kbit/s`,
      })),
      value: String(initialFfmpeg?.audioBitrate ?? 256_000),
      onChange: (bits) => {
        if (draft.video.encoder.kind === 'ffmpeg') {
          draft.video.encoder.audioBitrate = Number(bits) as (typeof AAC_BITRATES)[number];
        }
      },
    });
    const ffmpegNote = el('p', { class: 'export-note faint' });
    const codecRow = row('Codec', codec.element);
    const ffmpegRow = row('ffmpeg encoder', ffmpegEncoder.element, aacBitrate.element);

    // ---- Picture ----
    const sizeOf = (width: number, height: number) => `${width}x${height}`;
    const resolution = new Select<string>({
      label: 'Size',
      name: 'export-resolution',
      options: OUTPUT_RESOLUTIONS.map(({ width, height }) => ({
        value: sizeOf(width, height),
        label: `${width} × ${height}`,
      })),
      value: sizeOf(draft.video.width, draft.video.height),
      onChange: (value) => {
        const [width, height] = value.split('x').map(Number);
        draft.video.width = width as number;
        draft.video.height = height as number;
        update();
      },
    });
    const fps = new Select<string>({
      label: 'Frame rate',
      name: 'export-fps',
      options: FRAME_RATES.map((rate) => ({ value: String(rate), label: `${rate} fps` })),
      value: String(draft.video.fps),
      onChange: (value) => {
        draft.video.fps = Number(value) as ExportJob['video']['fps'];
        update();
      },
    });
    const quality = new Select<QualityPreset>({
      label: 'Quality',
      name: 'export-quality',
      options: QUALITY_PRESETS.map((preset) => ({ value: preset, label: QUALITY_LABELS[preset] })),
      value: draft.video.quality,
      onChange: (value) => {
        draft.video.quality = value;
        update();
      },
    });
    const bitrateNote = el('span', { class: 'export-bitrate faint num' });
    const blurFrames = new Select<string>({
      label: 'Frames blended',
      name: 'export-blur-frames',
      options: Array.from(
        { length: MOTION_BLUR_LIMITS.frames.max - MOTION_BLUR_LIMITS.frames.min + 1 },
        (_, index) => {
          const frames = MOTION_BLUR_LIMITS.frames.min + index;
          return { value: String(frames), label: `${frames} frames` };
        },
      ),
      value: String(draft.video.motionBlur.frames),
      onChange: (value) => {
        draft.video.motionBlur.frames = Number(value);
        update();
      },
    });
    const blur = createSwitch({
      label: 'Blend',
      name: 'export-motion-blur',
      checked: draft.video.motionBlur.enabled,
      onChange: (enabled) => {
        draft.video.motionBlur.enabled = enabled;
        update();
      },
    });
    const normalize = createSwitch({
      label: `Normalize loudness to ${draft.audio.targetLufs} LUFS`,
      name: 'export-normalize',
      checked: draft.audio.normalize,
      onChange: (on) => {
        draft.audio.normalize = on;
      },
    });

    // ---- Output ----
    const folderText = el('span', { class: 'export-folder', attrs: { 'data-export-folder': '' } });
    const browse = el('button', {
      class: 'btn btn--sm',
      text: 'Browse…',
      attrs: { type: 'button' },
    });
    const defaultFolder = el('button', {
      class: 'btn btn--ghost btn--sm',
      text: 'Default',
      attrs: { type: 'button' },
    });
    browse.addEventListener('click', () => {
      call('dialog.pickFolder', { title: 'Folder for the video' })
        .then((folder) => {
          if (folder === null) return;
          draft.output.folder = folder;
          update();
        })
        .catch((error: unknown) => showToast(describeError(error), 'error'));
    });
    defaultFolder.addEventListener('click', () => {
      draft.output.folder = null;
      update();
    });
    const nameInput = el('input', {
      attrs: {
        type: 'text',
        spellcheck: 'false',
        maxlength: String(MAX_TEMPLATE_LENGTH),
        'aria-label': 'File name',
        'data-export-name': '',
      },
    });
    nameInput.value = draft.output.fileNameTemplate;
    nameInput.addEventListener('input', () => {
      draft.output.fileNameTemplate = nameInput.value;
      update();
    });
    const namePreview = el('p', { class: 'export-preview', attrs: { 'data-export-preview': '' } });
    const summary = el('p', { class: 'export-summary', attrs: { 'data-export-summary': '' } });
    const errorText = el('p', { class: 'export-error', attrs: { role: 'alert' } });
    errorText.hidden = true;

    parts.body.append(
      el('div', { class: 'export-form' }, [
        row('Encoder', encoderKind.element),
        codecRow,
        ffmpegRow,
        ffmpegNote,
        row('Size', resolution.element),
        row('Frame rate', fps.element),
        row('Quality', quality.element, bitrateNote),
        row('Motion blur', blur, blurFrames.element),
        row('Audio', normalize),
        row('Folder', folderText, browse, defaultFolder),
        row('File name', el('label', { class: 'input export-name' }, [nameInput])),
        namePreview,
        summary,
        errorText,
      ]),
    );

    // ---- Footer ----
    const saveButton = el('button', {
      class: 'btn btn--ghost',
      attrs: { type: 'button', 'data-export-action': 'save' },
    });
    saveButton.append(icon('download'), 'Save job file…');
    const cancelButton = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-export-action': 'cancel' },
    });
    const exportButton = el('button', {
      class: 'btn btn--primary',
      attrs: { type: 'button', id: 'export-start', 'data-export-action': 'export' },
    });
    exportButton.append(icon('film'), 'Export');
    parts.footer.append(
      saveButton,
      el('span', { class: 'toolbar__spacer' }),
      cancelButton,
      exportButton,
    );

    function fileName(): ReturnType<typeof formatFileName> {
      return formatFileName(draft.output.fileNameTemplate, values ?? PLACEHOLDER_VALUES);
    }

    function update(): void {
      const { video } = draft;
      const usesFfmpeg = video.encoder.kind === 'ffmpeg';
      codecRow.hidden = usesFfmpeg;
      ffmpegRow.hidden = !usesFfmpeg;
      const encoders = usableEncoders(ffmpeg);
      ffmpegNote.hidden = !usesFfmpeg || encoders.length > 0;
      ffmpegNote.textContent =
        ffmpeg === null
          ? 'Looking for ffmpeg…'
          : 'No working ffmpeg was found. Choose one in the settings (Video export).';
      const bitrate = videoBitrate(video.quality, video.width, video.height, video.fps);
      bitrateNote.textContent = `≈ ${(bitrate / 1_000_000).toFixed(1)} Mbit/s`;
      blurFrames.element.hidden = !video.motionBlur.enabled;
      folderText.textContent = draft.output.folder ?? 'Videos › osu-replay-director (default)';
      defaultFolder.hidden = draft.output.folder === null;

      const name = fileName();
      const empty = draft.output.fileNameTemplate.trim() === '';
      namePreview.replaceChildren(`${name.name}.mp4`);
      namePreview.classList.toggle('is-placeholder', values === null);
      if (name.unknownTokens.length > 0) {
        namePreview.append(
          el('span', {
            class: 'export-warning',
            text: ` Unknown: ${name.unknownTokens.join(' ')}`,
          }),
        );
      }
      summary.textContent = videoSummary(draft, play);
      const blocked = empty || (usesFfmpeg && encoders.length === 0);
      exportButton.disabled = busy || blocked;
    }

    saveButton.addEventListener('click', () => saveJobFile(draft, fileName().name));
    cancelButton.addEventListener('click', () => parts.close());
    exportButton.addEventListener('click', () => {
      busy = true;
      errorText.hidden = true;
      update();
      call('export.enqueue', { job: structuredClone(draft) })
        .then((item) => {
          showToast(`Queued ${item.fileName}`, 'success');
          parts.close();
        })
        .catch((error: unknown) => {
          busy = false;
          errorText.textContent = describeError(error);
          errorText.hidden = false;
          update();
        });
    });

    update();
    libraryLists(draft)
      .then(({ sets, replays }) => {
        values = fileNameValues(draft, sets, replays, Date.now());
        play = playEstimate(draft, sets, replays);
        update();
      })
      .catch((error: unknown) => console.warn('The file name preview could not be read:', error));
    call('ffmpeg.status', {})
      .then((info) => {
        ffmpeg = info;
        const encoders = usableEncoders(info);
        if (encoders.length > 0) {
          ffmpegEncoder.setOptions(encoders.map((encoder) => ({ value: encoder, label: encoder })));
          const current =
            draft.video.encoder.kind === 'ffmpeg' ? draft.video.encoder.encoder : null;
          const chosen =
            current !== null && encoders.includes(current)
              ? current
              : (encoders[0] as FfmpegVideoEncoder);
          ffmpegEncoder.setValue(chosen);
          if (draft.video.encoder.kind === 'ffmpeg') draft.video.encoder.encoder = chosen;
        }
        update();
      })
      .catch(() => {
        ffmpeg = {
          found: false,
          path: null,
          userChosen: false,
          version: null,
          encoders: [],
          aac: false,
        };
        update();
      });
  });
}

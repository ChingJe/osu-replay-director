/**
 * The export dialog (from the player's "Export video…", Ctrl+E): the export settings (encoder,
 * size, frame rate, quality, motion blur, folder, name, which Settings › Video export edits too:
 * queueing a job keeps what was chosen there) with this job's range and the fade at its ends, the
 * loudness the project's master bus sets (shown, not set here), the
 * file name preview, the video's length (with intro and outro) and the estimated
 * render time; "Export" queues the job (`export.enqueue`) and "Save job file…" writes it as JSON
 * for the command line. The queue panel (`queue-panel.ts`) then shows its progress.
 */

import {
  AAC_BITRATES,
  FRAME_RATES,
  MAX_TEMPLATE_LENGTH,
  MOTION_BLUR_LIMITS,
  NO_FFMPEG_MEDIA,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
  formatFileName,
  rangeToken,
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
import { helpButton } from '../help/help-button.ts';
import type { ExportSettingsChoice, RangeFadePrefs } from '../prefs/export-prefs.ts';
import { call } from '../ipc.ts';
import { ENCODER_HELP, describeError } from '../messages.ts';
import { openDialog } from '../ui/dialog.ts';
import { markedRange, rangeOnGrid } from './export-range.ts';
import { confirmOffline } from './offline-warning.ts';
import type { OfflineHost } from './offline-warning.ts';
import { icon } from '../ui/icons.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { showToast } from '../ui/toast.ts';
import { fileNameValues } from './job-names.ts';
import { formatLength } from '../ui/time-format.ts';
import { exportRow } from './export-row.ts';
import { RangeFadeOptions } from './range-fade-options.ts';
import { playEstimate, videoSummary } from './video-summary.ts';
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
  range: '',
});

function row(label: string, ...controls: Node[]): HTMLElement {
  return exportRow(label, controls);
}

/** A row whose label has a "?" beside it, which says in short what the row is for. */
function helpRow(label: string, help: HTMLElement, ...controls: Node[]): HTMLElement {
  return exportRow(label, controls, help);
}

/** The text of the "?" beside Range. */
const RANGE_HELP =
  'Writes the whole video, or only the part between In and Out. Set In and Out in the studio (I and O) to write only a part.';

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

/** What the dialog needs of the studio's project besides the job. */
export interface ExportDialogHost extends OfflineHost {
  /** The In and Out marks (video ms; null: not set) and the video's length. */
  readonly marks: { readonly in: number | null; readonly out: number | null; readonly end: number };
  /** The range fade the dialog starts with (the last one chosen). */
  readonly rangeFade: RangeFadePrefs;
  /**
   * Keeps what the dialog was queued with as the settings (Video export): the dialog and the
   * settings edit one copy, so that the next dialog, and the settings page, start from it. The
   * range of this one export is not part of it.
   */
  remember(next: ExportSettingsChoice): void;
  /** Shows the studio's Mixer tab, where the loudness is set; the dialog closes. */
  openMixer(): void;
}

/** Opens the dialog for `job` (from `buildExportJob`); resolves when it closes. */
export function openExportDialog(job: ExportJob, host: ExportDialogHost): Promise<void> {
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
    // The loudness is the project's (its master bus): the dialog only says what it is.
    const { master } = draft.timeline;
    const mixerLink = el('button', {
      class: 'export-loudness__link',
      text: '(Mixer › Master)',
      attrs: { type: 'button', 'data-export-mixer-link': '' },
    });
    mixerLink.addEventListener('click', () => {
      parts.close();
      host.openMixer();
    });
    const loudness = el(
      'span',
      { class: 'export-loudness', attrs: { 'data-export-loudness': '' } },
      [master.normalize ? `Normalize to ${master.targetLufs} LUFS` : 'Off', mixerLink],
    );

    // ---- Range ----
    const marked = markedRange(host.marks);
    /** The marks on the frame grid of the video as it is set to be written. */
    const gridRange = (): ReturnType<typeof rangeOnGrid> | null =>
      marked === null ? null : rangeOnGrid(marked, draft.video.fps, host.marks.end);
    const fade = new RangeFadeOptions(host.rangeFade, () => update());
    const rangeSelect = new Segmented<'whole' | 'marks'>({
      label: 'Range',
      name: 'export-range',
      options: [
        { value: 'whole', label: 'Whole video' },
        { value: 'marks', label: 'In to Out' },
      ],
      value: draft.output.range === null ? 'whole' : 'marks',
      onChange: (value) => {
        const range = value === 'marks' ? gridRange()?.range : undefined;
        // The fade at its ends is set with the range's length, in `update`.
        draft.output.range = range === undefined ? null : { ...range, fadeMs: 0 };
        update();
      },
    });
    const marksButton =
      rangeSelect.element.querySelector<HTMLButtonElement>('[data-value="marks"]');
    if (marked === null && marksButton) marksButton.disabled = true;
    const rangeNote = el('span', {
      class: 'export-bitrate faint num',
      attrs: { 'data-export-range-note': '' },
    });
    /** Keeps the range on the frame grid of the frame rate now, and says so beside it. */
    const updateRange = (): void => {
      const grid = gridRange();
      const written = draft.output.range !== null && grid !== null ? grid.range : null;
      fade.update(written === null ? null : written.end - written.start);
      if (written !== null) draft.output.range = { ...written, fadeMs: fade.fadeMs };
      // Without marks there is nothing to say here; the "?" beside Range explains how to set them.
      rangeNote.textContent =
        grid === null
          ? ''
          : `${formatLength(grid.range.end - grid.range.start)}${
              grid.moved && draft.output.range !== null
                ? `, starting on the first frame at or after In at ${draft.video.fps} fps`
                : ''
            }`;
    };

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
      call('dialog.pickOutputFolder', { title: 'Folder for the video' })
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
        helpRow(
          'Encoder',
          helpButton('export-encoder', 'Encoder', ENCODER_HELP, 'export-video'),
          encoderKind.element,
        ),
        codecRow,
        ffmpegRow,
        ffmpegNote,
        row('Size', resolution.element),
        row('Frame rate', fps.element),
        row('Quality', quality.element, bitrateNote),
        row('Motion blur', blur, blurFrames.element),
        row('Loudness', loudness),
        helpRow(
          'Range',
          helpButton('export-range', 'Range', RANGE_HELP, 'export-video'),
          rangeSelect.element,
          rangeNote,
        ),
        fade.element,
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
      return formatFileName(draft.output.fileNameTemplate, {
        ...(values ?? PLACEHOLDER_VALUES),
        range: rangeToken(draft.output.range),
      });
    }

    function update(): void {
      const { video } = draft;
      updateRange();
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
      void queueJob().catch((error: unknown) => {
        busy = false;
        errorText.textContent = describeError(error);
        errorText.hidden = false;
        update();
      });
    });

    /** Queues the job, after the user has seen which files it lacks (if any). */
    async function queueJob(): Promise<void> {
      let job = structuredClone(draft);
      const missing = host.missing(job);
      if (missing.files.length > 0) {
        const decision = await confirmOffline(job, missing, host);
        if (decision.answer === 'cancel') {
          busy = false;
          update();
          return;
        }
        // Files replaced meanwhile are in the job: its look and time line, not its settings.
        job = {
          ...job,
          look: decision.job.look,
          timeline: decision.job.timeline,
          online: decision.job.online,
        };
        draft.look = job.look;
        draft.timeline = job.timeline;
        draft.online = job.online;
      }
      const item = await call('export.enqueue', { job });
      host.remember({
        video: structuredClone(job.video),
        output: { folder: job.output.folder, fileNameTemplate: job.output.fileNameTemplate },
        rangeFade: fade.value,
      });
      showToast(`Queued ${item.fileName}`, 'success');
      parts.close();
    }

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
          media: NO_FFMPEG_MEDIA,
        };
        update();
      });
  });
}

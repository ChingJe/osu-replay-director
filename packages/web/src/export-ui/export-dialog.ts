/**
 * The export dialog (from the player's "Export…", Ctrl+E): the export settings (encoder,
 * size, frame rate, quality, motion blur, folder, name, which Settings › Video export edits too:
 * queueing a job keeps what was chosen there) with this job's range, the
 * loudness the project's master bus sets (shown, not set here), the
 * file name preview, the video's length (with intro and outro) and the estimated
 * render time; "Export" queues the job (`export.enqueue`) and "Save job file…" writes it as JSON
 * for the command line. The queue panel (`queue-panel.ts`) then shows its progress.
 */

import {
  AAC_BITRATES,
  builtInEncoder,
  FRAME_RATES,
  MAX_TEMPLATE_LENGTH,
  MOTION_BLUR_LIMITS,
  NO_FFMPEG_MEDIA,
  QUALITY_PRESETS,
  NO_FFMPEG,
  formatFileName,
  outputSizes,
  rangeToken,
  usableEncoders,
  videoBitrate,
  withYoutubeFiles,
} from '@ord/core';
import type {
  BeatmapSetInfo,
  EncoderSettings,
  ExportJob,
  FfmpegInfo,
  FfmpegVideoEncoder,
  FileNameValues,
  QualityPreset,
  ReplayInfo,
} from '@ord/core';
import { shapeOf } from '@ord/core/edit';
import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import type { ExportSettingsChoice } from '../prefs/export-prefs.ts';
import { call } from '../ipc.ts';
import { ENCODER_HELP, MOTION_BLUR_HELP, describeError } from '../messages.ts';
import { openDialog } from '../ui/dialog.ts';
import { attachDropdown } from '../ui/dropdown.ts';
import { markedRange, rangeOnGrid } from './export-range.ts';
import { confirmOffline } from './offline-warning.ts';
import type { OfflineHost } from './offline-warning.ts';
import { icon } from '../ui/icons.ts';
import { exportInPractice, isPractising } from '../ui/practice-lock.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { showToast } from '../ui/toast.ts';
import { shutterChoices, shutterFraction, shutterPercent } from '../prefs/shutter-choices.ts';
import { fileNameValues } from './job-names.ts';
import { youtubeRow } from './youtube-row.ts';
import type { YoutubeFilesMaker } from './youtube-row.ts';
import { formatLength } from '../ui/time-format.ts';
import { exportRow } from './export-row.ts';
import {
  playEstimate,
  tooFastForReelsAndThreads,
  tooLongForShort,
  videoSummary,
} from './video-summary.ts';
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

/** The text of the "?" beside the summary's file size. */
const SIZE_HELP: readonly string[] = [
  'For a smaller file: a lower Quality, a smaller Size, only a part with Range, a lower Frame rate.',
  'The size is an estimate: a picture that moves little comes out smaller.',
];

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
  readonly youtube: { readonly on: boolean; readonly maker: YoutubeFilesMaker };
  /**
   * Keeps what the dialog was queued with as the settings (Video export): the dialog and the
   * settings edit one copy, so that the next dialog, and the settings page, start from it. The
   * range of this one export is not part of it.
   */
  remember(next: ExportSettingsChoice): void;
  /** Shows the studio's Mixer tab, where the loudness is set; the dialog closes. */
  openMixer(): void;
}

/** What every section of the dialog shares: the job being edited, and the redraw after a change. */
interface DialogContext {
  readonly draft: ExportJob;
  update(): void;
}

/** The encoder: built-in (with its codec) or ffmpeg (with its encoder and audio bitrate). */
function encoderSection({ draft, update }: DialogContext) {
  let codecChoice = draft.video.encoder.kind === 'webcodecs' ? draft.video.encoder.codec : 'h264';
  // The hardware choice of the settings goes with the built-in encoder; this dialog does not offer it.
  const hardware =
    draft.video.encoder.kind === 'webcodecs' ? draft.video.encoder.hardware : undefined;
  const builtIn = (codec: 'h264' | 'av1'): EncoderSettings => builtInEncoder(codec, hardware);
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
        draft.video.encoder = builtIn(codecChoice);
      } else {
        draft.video.encoder = {
          kind,
          encoder: ffmpegEncoder.value!,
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
      draft.video.encoder = builtIn(value);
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
  const note = el('p', { class: 'export-note faint' });
  const codecRow = row('Codec', codec.element);
  const ffmpegRow = row('ffmpeg encoder', ffmpegEncoder.element, aacBitrate.element);
  return {
    rows: [
      helpRow(
        'Encoder',
        helpButton('export-encoder', 'Encoder', ENCODER_HELP, 'export-video'),
        encoderKind.element,
      ),
      codecRow,
      ffmpegRow,
      note,
    ],
    /** Shows the rows of the encoder in use; false when it is ffmpeg and none works. */
    refresh(ffmpeg: FfmpegInfo | null): boolean {
      const usesFfmpeg = draft.video.encoder.kind === 'ffmpeg';
      codecRow.hidden = usesFfmpeg;
      ffmpegRow.hidden = !usesFfmpeg;
      const encoders = usableEncoders(ffmpeg);
      note.hidden = !usesFfmpeg || encoders.length > 0;
      note.textContent = ffmpeg === null ? 'Looking for ffmpeg…' : NO_FFMPEG;
      return !usesFfmpeg || encoders.length > 0;
    },
    /** Offers the encoders ffmpeg has, keeping the one chosen when it is among them. */
    offer(encoders: readonly FfmpegVideoEncoder[]): void {
      ffmpegEncoder.setOptions(encoders.map((encoder) => ({ value: encoder, label: encoder })));
      const current = draft.video.encoder.kind === 'ffmpeg' ? draft.video.encoder.encoder : null;
      const chosen =
        current !== null && encoders.includes(current)
          ? current
          : (encoders[0] as FfmpegVideoEncoder);
      ffmpegEncoder.setValue(chosen);
      if (draft.video.encoder.kind === 'ffmpeg') draft.video.encoder.encoder = chosen;
    },
  };
}

/** The picture: size, frame rate, quality and motion blur. */
function pictureSection({ draft, update }: DialogContext) {
  const sizeOf = (width: number, height: number) => `${width}x${height}`;
  const resolution = new Select<string>({
    label: 'Size',
    name: 'export-resolution',
    options: outputSizes(shapeOf(draft.timeline)).map(({ width, height }) => ({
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
  const blurShutter = new Select<string>({
    label: 'Shutter',
    name: 'export-blur-shutter',
    options: shutterChoices(draft.video.motionBlur.shutter).map((percent) => ({
      value: String(percent),
      label: `${percent} %`,
    })),
    value: String(shutterPercent(draft.video.motionBlur.shutter)),
    prefix: 'Shutter',
    onChange: (value) => {
      draft.video.motionBlur.shutter = shutterFraction(Number(value));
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
  return {
    rows: [
      row('Size', resolution.element),
      row('Frame rate', fps.element),
      row('Quality', quality.element, bitrateNote),
      helpRow(
        'Motion blur',
        helpButton('export-motion-blur', 'Motion blur', MOTION_BLUR_HELP, 'export-video'),
        blur,
        blurFrames.element,
        blurShutter.element,
      ),
    ],
    refresh(): void {
      const { video } = draft;
      const bitrate = videoBitrate(video.quality, video.width, video.height, video.fps);
      bitrateNote.textContent = `≈ ${(bitrate / 1_000_000).toFixed(1)} Mbit/s`;
      blurFrames.element.hidden = !video.motionBlur.enabled;
      blurShutter.element.hidden = !video.motionBlur.enabled;
    },
  };
}

/** The loudness is the project's (its master bus): the dialog only says what it is. */
function loudnessRow(draft: ExportJob, host: ExportDialogHost, close: () => void): HTMLElement {
  const { master } = draft.timeline;
  const mixerLink = el('button', {
    class: 'export-loudness__link',
    text: 'Mixer › Master',
    attrs: { type: 'button', 'data-export-mixer-link': '' },
  });
  mixerLink.addEventListener('click', () => {
    close();
    host.openMixer();
  });
  const loudness = el('span', { class: 'export-loudness', attrs: { 'data-export-loudness': '' } }, [
    master.normalize ? `Normalize to ${master.targetLufs} LUFS` : 'Off',
    mixerLink,
  ]);
  return row('Loudness', loudness);
}

/** The range: the whole video, or the part between the studio's In and Out marks. */
function rangeSection({ draft, update }: DialogContext, host: ExportDialogHost) {
  const marked = markedRange(host.marks);
  /** The marks on the frame grid of the video as it is set to be written. */
  const gridRange = (): ReturnType<typeof rangeOnGrid> | null =>
    marked === null ? null : rangeOnGrid(marked, draft.video.fps, host.marks.end);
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
      draft.output.range = range === undefined ? null : { ...range };
      update();
    },
  });
  const marksButton = rangeSelect.element.querySelector<HTMLButtonElement>('[data-value="marks"]');
  if (marked === null && marksButton) marksButton.disabled = true;
  const note = el('span', {
    class: 'export-bitrate faint num',
    attrs: { 'data-export-range-note': '' },
  });
  return {
    rows: [
      helpRow(
        'Range',
        helpButton('export-range', 'Range', RANGE_HELP, 'export-video'),
        rangeSelect.element,
        note,
      ),
    ],
    /** Keeps the range on the frame grid of the frame rate now, and says so beside it. */
    refresh(): void {
      const grid = gridRange();
      const written = draft.output.range !== null && grid !== null ? grid.range : null;
      if (written !== null) draft.output.range = { ...written };
      // Without marks there is nothing to say here; the "?" beside Range explains how to set them.
      note.textContent =
        grid === null
          ? ''
          : `${formatLength(grid.range.end - grid.range.start)}${
              grid.moved && draft.output.range !== null
                ? `, starting on the first frame at or after In at ${draft.video.fps} fps`
                : ''
            }`;
    },
  };
}

/** The output: the folder and the file name template, and the preview of the name. */
function outputSection({ draft, update }: DialogContext) {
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
  return {
    rows: [
      row('Folder', folderText, browse, defaultFolder),
      row('File name', el('label', { class: 'input export-name' }, [nameInput])),
      namePreview,
    ],
    /** Shows the folder and the file name `name` makes; false when the template is empty. */
    refresh(
      name: ReturnType<typeof formatFileName>,
      placeholder: boolean,
      youtubeFiles: boolean,
    ): boolean {
      folderText.textContent = draft.output.folder ?? 'Videos › osu-replay-director (default)';
      defaultFolder.hidden = draft.output.folder === null;
      const video = `${name.name}.mp4`;
      namePreview.replaceChildren(youtubeFiles ? withYoutubeFiles(video) : video);
      namePreview.classList.toggle('is-placeholder', placeholder);
      if (name.unknownTokens.length > 0) {
        namePreview.append(
          el('span', {
            class: 'export-warning',
            text: ` Unknown: ${name.unknownTokens.join(' ')}`,
          }),
        );
      }
      return draft.output.fileNameTemplate.trim() !== '';
    },
  };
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
      onClose: () => {
        host.youtube.maker.dispose();
        resolve();
      },
    });

    const context: DialogContext = { draft, update: () => update() };
    const encoder = encoderSection(context);
    const picture = pictureSection(context);
    const loudness = loudnessRow(draft, host, () => parts.close());
    const range = rangeSection(context, host);
    const youtube = youtubeRow(host.youtube.on, host.youtube.maker, () => update());
    const output = outputSection(context);
    const summary = el('span', { attrs: { 'data-export-summary': '' } });
    const summaryLine = el('p', { class: 'export-summary' }, [
      summary,
      helpButton('export-size', 'File size', SIZE_HELP, 'export-video'),
    ]);
    const shortNote = el('p', {
      class: 'export-note export-warning',
      text: 'Longer than 3 minutes: YouTube will not treat it as a Short',
      attrs: { 'data-export-short-note': '' },
    });
    const rateNote = el('p', {
      class: 'export-note export-warning',
      text: 'Reels and Threads take 60 fps at most',
      attrs: { 'data-export-rate-note': '' },
    });
    const errorText = el('p', { class: 'export-error', attrs: { role: 'alert' } });
    errorText.hidden = true;

    const form = el('div', { class: 'export-form' }, [
      ...encoder.rows,
      ...picture.rows,
      loudness,
      ...range.rows,
      ...youtube.rows,
      ...output.rows,
      summaryLine,
      shortNote,
      rateNote,
      errorText,
    ]);
    parts.body.append(form);

    // The job file is for the command line, a power feature: it sits in a menu in the header.
    const moreButton = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: { type: 'button', 'aria-label': 'More', 'data-export-more': '' },
    });
    moreButton.append(icon('ellipsis'));
    parts.dialog.querySelector('.dialog__head .icon-btn')?.before(moreButton);
    attachDropdown(moreButton, [
      {
        label: 'Save job file…',
        icon: 'download',
        name: 'save-job-file',
        run: () => saveJobFile(draft, fileName().name),
      },
    ]);
    const cancelButton = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-export-action': 'cancel' },
    });
    const exportButton = el('button', {
      class: 'btn btn--primary',
      attrs: { type: 'button', id: 'export-start', 'data-export-action': 'export' },
    });
    const showPreparing = (on: boolean): void =>
      exportButton.replaceChildren(
        ...(on ? [el('span', { class: 'spinner' }), 'Preparing…'] : [icon('film'), 'Export']),
      );
    showPreparing(false);
    parts.footer.append(el('span', { class: 'toolbar__spacer' }), cancelButton, exportButton);

    function fileName(): ReturnType<typeof formatFileName> {
      return formatFileName(draft.output.fileNameTemplate, {
        ...(values ?? PLACEHOLDER_VALUES),
        range: rangeToken(draft.output.range),
      });
    }

    function update(): void {
      range.refresh();
      const encoderUsable = encoder.refresh(ffmpeg);
      picture.refresh();
      const named = output.refresh(fileName(), values === null, youtube.on);
      summary.textContent = videoSummary(draft, play);
      summaryLine.hidden = play === null;
      shortNote.hidden = !tooLongForShort(draft);
      rateNote.hidden = !tooFastForReelsAndThreads(draft);
      form.inert = busy;
      exportButton.disabled = busy || !named || !encoderUsable;
    }

    cancelButton.addEventListener('click', () => parts.close());
    exportButton.addEventListener('click', () => {
      busy = true;
      errorText.hidden = true;
      update();
      void queueJob().catch((error: unknown) => {
        busy = false;
        showPreparing(false);
        errorText.textContent = describeError(error);
        errorText.hidden = false;
        update();
      });
    });

    /** Queues the job, after the user has seen which files it lacks (if any). */
    async function queueJob(): Promise<void> {
      if (isPractising()) {
        parts.close();
        exportInPractice();
        return;
      }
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
      if (youtube.on) showPreparing(true);
      const beside = youtube.on ? await host.youtube.maker.make() : null;
      if (!parts.dialog.open) return;
      if (youtube.on && beside === null) {
        busy = false;
        showPreparing(false);
        update();
        return;
      }
      const item = await call('export.enqueue', {
        job,
        ...(beside === null ? {} : { youtube: beside }),
      });
      host.remember({
        video: structuredClone(job.video),
        output: { folder: job.output.folder, fileNameTemplate: job.output.fileNameTemplate },
        youtubeFiles: youtube.on,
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
        if (encoders.length > 0) encoder.offer(encoders);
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

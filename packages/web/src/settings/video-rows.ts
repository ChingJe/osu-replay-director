/**
 * The rows of the Video export category, all of them `Prefs.export` (what a new export starts
 * from): the encoder (built-in with its codec, or the user's ffmpeg with its path, its encoders
 * and their test), resolution, frame rate, quality (with the bitrate it gives), motion blur and
 * its frames (with a rough render time), the audio codec, loudness normalisation, the output
 * folder and the file name template (tokens, live preview and warnings).
 */

import {
  AAC_BITRATES,
  builtInEncoder,
  DEFAULT_FILE_NAME_TEMPLATE,
  tokensFor,
  FRAME_RATES,
  MAX_TEMPLATE_LENGTH,
  MOTION_BLUR_LIMITS,
  OPUS_BITRATE,
  OUTPUT_RESOLUTIONS,
  QUALITY_PRESETS,
  usableEncoders,
  videoBitrate,
} from '@ord/core';
import type {
  AacBitrate,
  EncoderSettings,
  ExportNotices,
  FfmpegInfo,
  FfmpegVideoEncoder,
  FrameRate,
  QualityPreset,
  VideoSettings,
  WebCodecsCodec,
  WebCodecsHardware,
} from '@ord/core';
import { el } from '../dom.ts';
import type { ExportPrefs } from '../prefs/export-prefs.ts';
import { call } from '../ipc.ts';
import { SHUTTER_HELP } from '../messages.ts';
import { SHUTTER_STEP_PERCENT, shutterFraction, shutterPercent } from '../prefs/shutter-choices.ts';
import { icon } from '../ui/icons.ts';
import { Segmented } from '../ui/segmented.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { fileNamePreview, fileNameWarnings } from './file-name-preview.ts';
import { ffmpegHint } from './ffmpeg-hint.ts';
import type { HintPart } from './ffmpeg-hint.ts';
import { slider } from '../ui/slider.ts';
import { actionButton, note, pathText, statusBadge } from './settings-context.ts';
import type { SettingsContext } from './settings-context.ts';
import { ownRulesReason } from './start-rows.ts';
import { EXAMPLE_VIDEO_MINUTES, renderEstimate } from './video-estimate.ts';
import { formatCount } from '../text-format.ts';

const QUALITY_LABELS: Readonly<Record<QualityPreset, string>> = {
  draft: 'Draft',
  balanced: 'Balanced',
  high: 'High',
  archive: 'Archive',
};

/** How each ffmpeg encoder is named in the list. */
const ENCODER_LABELS: Readonly<Record<FfmpegVideoEncoder, string>> = {
  libx264: 'Software x264 (CPU) · H.264',
  h264_nvenc: 'NVIDIA NVENC · H.264',
  hevc_nvenc: 'NVIDIA NVENC · HEVC',
  av1_nvenc: 'NVIDIA NVENC · AV1',
  h264_qsv: 'Intel QSV · H.264',
  hevc_qsv: 'Intel QSV · HEVC',
  av1_qsv: 'Intel QSV · AV1',
  h264_amf: 'AMD AMF · H.264',
  hevc_amf: 'AMD AMF · HEVC',
  av1_amf: 'AMD AMF · AV1',
};

/** The ffmpeg encoder a switch to ffmpeg starts with, and its audio bitrate. */
const DEFAULT_FFMPEG: Extract<EncoderSettings, { kind: 'ffmpeg' }> = {
  kind: 'ffmpeg',
  encoder: 'libx264',
  audioBitrate: 256_000,
};

function exportPrefs(ctx: SettingsContext): ExportPrefs {
  return ctx.prefs().export;
}

function setVideo(ctx: SettingsContext, patch: Partial<VideoSettings>): void {
  const current = exportPrefs(ctx);
  ctx.update({ export: { ...current, video: { ...current.video, ...patch } } });
}

/** Whether the export uses ffmpeg. */
export function usesFfmpeg(ctx: SettingsContext): boolean {
  return exportPrefs(ctx).video.encoder.kind === 'ffmpeg';
}

export function encoderControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<'webcodecs' | 'ffmpeg'>({
    label: 'Encoder',
    name: 'encoder',
    options: [
      { value: 'webcodecs', label: 'Built-in' },
      { value: 'ffmpeg', label: 'FFmpeg' },
    ],
    value: exportPrefs(ctx).video.encoder.kind,
    onChange: (kind) => {
      setVideo(ctx, {
        encoder: kind === 'ffmpeg' ? DEFAULT_FFMPEG : builtInEncoder('h264'),
      });
      if (kind === 'ffmpeg' && ctx.data.ffmpeg === null)
        findFfmpeg(ctx, () => call('ffmpeg.status', {}));
      // The codec, ffmpeg's and the audio codec's rows change.
      ctx.refresh();
    },
  }).element;
}

/** The built-in encoder's settings as they are now (the defaults when ffmpeg is the encoder). */
function currentBuiltIn(ctx: SettingsContext): Extract<EncoderSettings, { kind: 'webcodecs' }> {
  const { encoder } = exportPrefs(ctx).video;
  return encoder.kind === 'webcodecs' ? encoder : builtInEncoder('h264');
}

export function codecControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<WebCodecsCodec>({
    label: 'Video codec',
    name: 'codec',
    options: [
      { value: 'h264', label: 'H.264' },
      { value: 'av1', label: 'AV1' },
    ],
    value: currentBuiltIn(ctx).codec,
    // The hardware choice is the built-in encoder's too: it stays when the codec changes. The
    // encoder is read when the choice is made, not when the row was built.
    onChange: (codec) =>
      setVideo(ctx, { encoder: builtInEncoder(codec, currentBuiltIn(ctx).hardware) }),
  }).element;
}

/** Which video encoder the built-in encoder may use (`EncoderSettings.hardware`; absent is Auto). */
export function hardwareControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<WebCodecsHardware>({
    label: 'Hardware acceleration',
    name: 'hardware',
    options: [
      { value: 'auto', label: 'Auto' },
      { value: 'software', label: 'Software only' },
    ],
    value: currentBuiltIn(ctx).hardware ?? 'auto',
    // Auto is stored as no field at all, so that the choice reads the same as before it existed.
    onChange: (hardware) =>
      setVideo(ctx, { encoder: builtInEncoder(currentBuiltIn(ctx).codec, hardware) }),
  }).element;
}

/** Asks the main process about ffmpeg (`request`), showing the row busy meanwhile. */
export function findFfmpeg(ctx: SettingsContext, request: () => Promise<FfmpegInfo>): void {
  ctx.data.ffmpegBusy = true;
  ctx.refreshRow('ffmpeg');
  request()
    .then((info) => {
      ctx.data.ffmpeg = info;
    })
    .catch((error: unknown) => ctx.report(error))
    .finally(() => {
      ctx.data.ffmpegBusy = false;
      ctx.refreshRow('ffmpeg');
    });
}

/** A piece of the install hint as an element or text. */
function hintNode(part: HintPart): Node | string {
  if (part.kind === 'text') return part.text;
  if (part.kind === 'code') return el('code', { class: 'mono', text: part.text });
  return el('a', {
    text: part.text,
    attrs: { href: part.href, target: '_blank', rel: 'noreferrer' },
  });
}

export function ffmpegControl(ctx: SettingsContext): HTMLElement {
  const info = ctx.data.ffmpeg;
  const busy = ctx.data.ffmpegBusy;
  const browse = actionButton('Browse…', 'ffmpeg-browse', () => {
    call('dialog.pickExecutable', { title: 'Choose ffmpeg' })
      .then((token) => {
        if (token !== null) findFfmpeg(ctx, () => call('ffmpeg.configure', { token }));
      })
      .catch((error: unknown) => ctx.report(error));
  });
  browse.disabled = busy;
  // The answer is kept for the whole run: a program installed meanwhile is found only by asking again.
  const searchAgain = actionButton(
    'Search again',
    'ffmpeg-search',
    () => findFfmpeg(ctx, () => call('ffmpeg.refresh', {})),
    'btn--ghost',
  );
  searchAgain.disabled = busy;
  const head: HTMLElement[] = [];
  if (busy) head.push(statusBadge('busy', 'Looking for ffmpeg…'));
  else if (info === null) head.push(statusBadge('off', 'Not looked for yet'));
  else if (info.found) head.push(statusBadge('ok', `Found · ${info.version ?? 'unknown version'}`));
  else
    head.push(statusBadge('bad', info.userChosen ? 'The chosen file does not work' : 'Not found'));
  const children: HTMLElement[] = [
    el('div', { class: 'setting-card__head', attrs: { 'data-field': 'ffmpeg-state' } }, head),
    el('div', { class: 'setting-path-row' }, [
      pathText(info?.path ?? null, 'No ffmpeg found on the PATH or in the usual places'),
      browse,
      searchAgain,
      ...(info?.userChosen
        ? [
            actionButton(
              'Find automatically',
              'ffmpeg-auto',
              () => findFfmpeg(ctx, () => call('ffmpeg.configure', { token: null })),
              'btn--ghost',
            ),
          ]
        : []),
    ]),
  ];
  if (info !== null && !info.found && !busy) {
    children.push(
      note('warning', [
        icon('triangle-alert'),
        el(
          'span',
          { attrs: { 'data-field': 'ffmpeg-hint' } },
          ffmpegHint(ctx.data.app?.platform ?? null).map(hintNode),
        ),
      ]),
    );
  }
  if (info?.found) {
    const { encoder } = exportPrefs(ctx).video;
    const chosen = encoder.kind === 'ffmpeg' ? encoder.encoder : 'libx264';
    const usable = usableEncoders(info);
    const options = (usable.includes(chosen) ? usable : [chosen, ...usable]).map((value) => ({
      value,
      label: `${ENCODER_LABELS[value]}${info.encoders.find((support) => support.encoder === value)?.state === 'untested' ? ' · not tested' : ''}`,
    }));
    const select = new Select<FfmpegVideoEncoder>({
      label: 'FFmpeg encoder',
      name: 'ffmpeg-encoder',
      options,
      value: chosen,
      onChange: (value) => {
        const audioBitrate =
          encoder.kind === 'ffmpeg' ? encoder.audioBitrate : DEFAULT_FFMPEG.audioBitrate;
        setVideo(ctx, { encoder: { kind: 'ffmpeg', encoder: value, audioBitrate } });
      },
    });
    const test = actionButton('Test encoders', 'ffmpeg-test', () =>
      findFfmpeg(ctx, () => call('ffmpeg.testEncoders', {})),
    );
    test.disabled = busy;
    const unusable = info.encoders
      .filter((support) => support.state === 'failed' || support.state === 'missing')
      .map(
        (support) =>
          `${ENCODER_LABELS[support.encoder]} (${support.state === 'failed' ? 'did not work' : 'not in this build'})`,
      );
    children.push(el('div', { class: 'setting-inline' }, [select.element, test]));
    if (unusable.length > 0) {
      children.push(
        el('p', {
          class: 'setting-detail',
          attrs: { 'data-field': 'ffmpeg-unusable' },
          text: `Not available: ${unusable.join(', ')}.`,
        }),
      );
    }
  }
  return el(
    'div',
    {
      class: 'setting-card',
      attrs: { 'data-ffmpeg': info === null ? 'unknown' : info.found ? 'found' : 'missing' },
    },
    children,
  );
}

export function resolutionControl(ctx: SettingsContext): HTMLElement {
  const { width, height } = exportPrefs(ctx).video;
  const select = new Select<string>({
    label: 'Resolution',
    name: 'resolution',
    options: OUTPUT_RESOLUTIONS.map((size) => ({
      value: `${size.width}x${size.height}`,
      label: `${size.width} × ${size.height} (${size.height === 2160 ? '4K' : `${size.height}p`})`,
    })),
    value: `${width}x${height}`,
    onChange: (value) => {
      const [w, h] = value.split('x').map(Number) as [number, number];
      setVideo(ctx, { width: w, height: h });
      ctx.refreshRow('quality');
    },
  });
  return select.element;
}

export function fpsControl(ctx: SettingsContext): HTMLElement {
  return new Segmented<string>({
    label: 'Frame rate',
    name: 'fps',
    options: FRAME_RATES.map((fps) => ({ value: String(fps), label: `${fps} fps` })),
    value: String(exportPrefs(ctx).video.fps),
    onChange: (value) => {
      setVideo(ctx, { fps: Number(value) as FrameRate });
      ctx.refreshRow('quality');
      ctx.refreshRow('motion-blur');
    },
  }).element;
}

export function qualityControl(ctx: SettingsContext): HTMLElement {
  const { video } = exportPrefs(ctx);
  const bitrate = el('span', { class: 'setting-detail num', attrs: { 'data-field': 'bitrate' } });
  const showBitrate = (quality: QualityPreset): void => {
    const mbits = videoBitrate(quality, video.width, video.height, video.fps) / 1_000_000;
    bitrate.textContent = `about ${mbits.toFixed(mbits < 10 ? 1 : 0)} Mbit/s at ${video.height}p${video.fps}`;
  };
  const presets = new Segmented<QualityPreset>({
    label: 'Quality',
    name: 'quality',
    options: QUALITY_PRESETS.map((value) => ({ value, label: QUALITY_LABELS[value] })),
    value: video.quality,
    onChange: (quality) => {
      setVideo(ctx, { quality });
      showBitrate(quality);
    },
  });
  showBitrate(video.quality);
  return el('div', { class: 'setting-stack setting-stack--end' }, [presets.element, bitrate]);
}

export function motionBlurControl(ctx: SettingsContext): HTMLElement {
  const { motionBlur, fps } = exportPrefs(ctx).video;
  const estimate = el('span', { attrs: { 'data-field': 'blur-estimate' } });
  const showEstimate = (frames: number): void => {
    const result = renderEstimate(fps, frames);
    estimate.replaceChildren(
      'Draws ',
      el('b', { class: 'num', text: formatCount(result.framesPerSecond) }),
      ' frames per second of video, so rendering takes about ',
      el('b', { text: `${result.factor}×` }),
      ` as long: a ${EXAMPLE_VIDEO_MINUTES}-minute video at ${fps} fps roughly ${result.minutesWith} min instead of ${result.minutesWithout} min (an estimate; it depends on the computer).`,
    );
  };
  const frames = slider({
    name: 'blur-frames',
    label: 'Frames blended',
    min: MOTION_BLUR_LIMITS.frames.min,
    max: MOTION_BLUR_LIMITS.frames.max,
    step: 1,
    value: motionBlur.frames,
    format: (value) => `${value} frames`,
    onInput: (value) => {
      setVideo(ctx, { motionBlur: { ...exportPrefs(ctx).video.motionBlur, frames: value } });
      showEstimate(value);
    },
  });
  showEstimate(motionBlur.frames);
  const shutter = slider({
    name: 'blur-shutter',
    label: 'Shutter',
    min: shutterPercent(MOTION_BLUR_LIMITS.shutter.min),
    max: shutterPercent(MOTION_BLUR_LIMITS.shutter.max),
    step: SHUTTER_STEP_PERCENT,
    value: shutterPercent(motionBlur.shutter),
    format: (value) => `${value} %`,
    onInput: (value) => {
      setVideo(ctx, {
        motionBlur: { ...exportPrefs(ctx).video.motionBlur, shutter: shutterFraction(value) },
      });
    },
  });
  const details = el('div', { class: 'setting-stack', attrs: { 'data-field': 'blur-details' } }, [
    el('div', { class: 'setting-labelled' }, [
      el('span', { class: 'setting-labelled__label', text: 'Frames blended' }),
      frames,
    ]),
    el('div', { class: 'setting-labelled' }, [
      el('span', { class: 'setting-labelled__label', text: 'Shutter' }),
      shutter,
    ]),
    el('span', {
      class: 'setting-detail',
      attrs: { 'data-field': 'blur-shutter-hint' },
      text: SHUTTER_HELP,
    }),
    note('info', [icon('clock'), estimate]),
  ]);
  details.hidden = !motionBlur.enabled;
  const toggle = createSwitch({
    label: 'Motion blur',
    stateText: { on: 'On', off: 'Off' },
    checked: motionBlur.enabled,
    name: 'motion-blur',
    onChange: (enabled) => {
      setVideo(ctx, { motionBlur: { ...exportPrefs(ctx).video.motionBlur, enabled } });
      details.hidden = !enabled;
    },
  });
  return el('div', { class: 'setting-stack' }, [toggle, details]);
}

export function audioCodecControl(ctx: SettingsContext): HTMLElement {
  const { encoder } = exportPrefs(ctx).video;
  if (encoder.kind !== 'ffmpeg') {
    return el('span', {
      class: 'setting-value',
      attrs: { 'data-field': 'audio-codec' },
      text: `Opus · ${OPUS_BITRATE / 1000} kbit/s (built-in encoder)`,
    });
  }
  return new Select<string>({
    label: 'Audio codec',
    name: 'aac-bitrate',
    options: AAC_BITRATES.map((bitrate) => ({
      value: String(bitrate),
      label: `AAC · ${bitrate / 1000} kbit/s`,
    })),
    value: String(encoder.audioBitrate),
    onChange: (value) =>
      setVideo(ctx, { encoder: { ...encoder, audioBitrate: Number(value) as AacBitrate } }),
  }).element;
}

/** What the intro cards of a new project play under them: nothing, or the song from its preview point. */
export function introMusicControl(ctx: SettingsContext): HTMLElement {
  const control = new Segmented<'none' | 'preview'>({
    label: 'Music under the intro cards',
    name: 'intro-music',
    options: [
      { value: 'none', label: 'None' },
      { value: 'preview', label: 'Song preview' },
    ],
    value: exportPrefs(ctx).timeline.intro.music,
    onChange: (music) => {
      const current = exportPrefs(ctx);
      const timeline = { ...current.timeline, intro: { ...current.timeline.intro, music } };
      ctx.update({ export: { ...current, timeline } });
    },
  });
  // The layout preset new projects start from has its own value: this one is not used.
  control.disable(ownRulesReason(ctx));
  return control.element;
}

export function loudnessControl(ctx: SettingsContext): HTMLElement {
  const reason = ownRulesReason(ctx);
  return createSwitch({
    label: 'New projects: to -14 LUFS',
    disabled: reason !== null,
    ...(reason === null ? {} : { tip: reason }),
    checked: exportPrefs(ctx).timeline.mix.master.normalize,
    name: 'loudness',
    onChange: (normalize) => {
      const current = exportPrefs(ctx);
      const { mix } = current.timeline;
      const timeline = {
        ...current.timeline,
        mix: { ...mix, master: { ...mix.master, normalize } },
      };
      ctx.update({ export: { ...current, timeline } });
    },
  });
}

function setOutput(ctx: SettingsContext, patch: Partial<ExportPrefs['output']>): void {
  const current = exportPrefs(ctx);
  ctx.update({ export: { ...current, output: { ...current.output, ...patch } } });
}

export function outputFolderControl(ctx: SettingsContext): HTMLElement {
  const { folder } = exportPrefs(ctx).output;
  const change = actionButton('Change…', 'output-folder', () => {
    call('dialog.pickOutputFolder', { title: 'Choose the folder for videos' })
      .then((picked) => {
        if (picked === null) return;
        setOutput(ctx, { folder: picked });
        ctx.refreshRow('output-folder');
      })
      .catch((error: unknown) => ctx.report(error));
  });
  const parts: HTMLElement[] = [pathText(folder, 'Videos/osu-replay-director (default)'), change];
  if (folder !== null) {
    parts.push(
      actionButton(
        'Reset to default',
        'output-folder-default',
        () => {
          setOutput(ctx, { folder: null });
          ctx.refreshRow('output-folder');
        },
        'btn--ghost',
      ),
    );
  }
  const control = el('div', {}, [el('div', { class: 'setting-path-row' }, parts)]);
  if (folder === null) return control;
  // A folder on a network share that was remembered without being chosen with the picker must
  // be chosen again.
  call('export.checkOutputFolder', { folder })
    .then((usable) => {
      if (usable) return;
      const warning = note('warning', [
        'This folder is on a network share and has to be chosen again before videos can be saved there: use Change….',
      ]);
      warning.setAttribute('data-field', 'output-folder-unchosen');
      control.append(warning);
    })
    .catch((error: unknown) => ctx.report(error));
  return control;
}

export function fileNameControl(ctx: SettingsContext): HTMLElement {
  const input = el('input', {
    class: 'mono',
    attrs: {
      type: 'text',
      spellcheck: 'false',
      maxlength: String(MAX_TEMPLATE_LENGTH + 50),
      'aria-label': 'File name template',
      'data-field': 'file-name',
    },
  });
  input.value = exportPrefs(ctx).output.fileNameTemplate;
  const example = el('code', { class: 'mono', attrs: { 'data-field': 'file-name-preview' } });
  const warnings = el('ul', {
    class: 'setting-warnings',
    attrs: { 'data-field': 'file-name-warnings', 'aria-live': 'polite' },
  });
  const show = (): void => {
    const preview = fileNamePreview(input.value);
    example.textContent = preview.fileName;
    warnings.replaceChildren(
      ...fileNameWarnings(preview).map((text) => el('li', {}, [icon('triangle-alert'), text])),
    );
  };
  const save = (): void => {
    show();
    // A template exports refuse is not kept; the box still shows it with its warning.
    if (input.value.length <= MAX_TEMPLATE_LENGTH)
      setOutput(ctx, { fileNameTemplate: input.value });
  };
  input.addEventListener('input', save);
  const tokens = el(
    'div',
    { class: 'setting-tokens' },
    tokensFor('fileName').map((token) => {
      const chip = el('button', {
        class: 'chip mono',
        text: `{${token}}`,
        attrs: { type: 'button', 'data-token': token },
      });
      chip.addEventListener('click', () => {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        input.setRangeText(`{${token}}`, start, end, 'end');
        input.focus();
        save();
      });
      return chip;
    }),
  );
  const reset = actionButton(
    'Reset',
    'file-name-default',
    () => {
      input.value = DEFAULT_FILE_NAME_TEMPLATE;
      save();
    },
    'btn--ghost',
  );
  show();
  return el('div', { class: 'setting-stack' }, [
    el('div', { class: 'setting-inline setting-inline--grow' }, [
      el('div', { class: 'input' }, [input]),
      reset,
    ]),
    tokens,
    el('p', { class: 'setting-detail' }, ['Example: ', example]),
    warnings,
  ]);
}

export function youtubeFilesControl(ctx: SettingsContext): HTMLElement {
  return createSwitch({
    label: 'YouTube files',
    stateText: { on: 'On', off: 'Off' },
    checked: exportPrefs(ctx).youtubeFiles,
    name: 'youtube-files',
    onChange: (youtubeFiles) => ctx.update({ export: { ...exportPrefs(ctx), youtubeFiles } }),
  });
}

export function exportNoticeControl(
  ctx: SettingsContext,
  key: keyof ExportNotices,
  label: string,
): HTMLElement {
  return createSwitch({
    label,
    stateText: { on: 'On', off: 'Off' },
    checked: ctx.prefs().exportNotices[key],
    name: key,
    onChange: (on) => ctx.update({ exportNotices: { ...ctx.prefs().exportNotices, [key]: on } }),
  });
}

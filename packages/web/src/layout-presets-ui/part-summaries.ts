/**
 * The parts of a layout preset in words: each part's title and a one-line summary of what the
 * layout preset has in it, for the import preview and the export dialog.
 */

import { BUILTIN_STYLES, SCENE_KINDS, THUMBNAIL_TEMPLATES } from '@ord/core';
import type { LayoutPreset, LayoutPresetPart } from '@ord/core';
import type { CardRule, TimelineRules } from '@ord/core/edit';

export const PART_TITLES: Readonly<Record<LayoutPresetPart, string>> = {
  layout: 'Layout',
  theme: 'Widget look & accent colour',
  scenes: 'Scene cards',
  timeline: 'Intro, outro, failure & mix',
  tracks: 'Tracks & clips',
  skin: 'Skin & gameplay look',
  cursor: 'Auto cursor',
  export: 'Video export settings',
  thumb: 'Thumbnail style',
  youtube: 'YouTube title & description',
};

const SCENE_NAMES: Readonly<Record<string, string>> = {
  gameplay: 'Gameplay',
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
  failCard: 'Failure card',
};

/** `1.5 MB`, `840 KB`, `12 B`. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function slot(name: string, value: Readonly<CardRule>): string {
  return `${name} ${value.enabled ? `${value.duration / 1000} s` : 'off'}`;
}

/** The mix a new project starts with, in a few words: the loudness it is set to, or the master volume without one. */
function mixSummary({ master }: Readonly<TimelineRules['mix']>): string {
  return master.normalize
    ? `loudness ${master.targetLufs} LUFS`
    : `master ${master.volumeDb} dB, not normalised`;
}

/** What `layoutPreset` has in its part `part`, in a line; empty when it has no such part. */
export function partSummary(layoutPreset: Readonly<LayoutPreset>, part: LayoutPresetPart): string {
  const { parts } = layoutPreset;
  switch (part) {
    case 'layout': {
      const elements = parts.layout?.elements;
      if (elements === undefined) return '';
      const shown = elements.filter((element) => element.visible);
      const counts = Object.keys(SCENE_NAMES)
        .map((scene) => [
          SCENE_NAMES[scene],
          shown.filter((element) => element.scenes.includes(scene as never)).length,
        ])
        .filter(([, count]) => count !== 0)
        .map(([name, count]) => `${name} ${count}`);
      return `${shown.length} element${shown.length === 1 ? '' : 's'} shown · ${counts.join(' · ')}`;
    }
    case 'theme':
      return parts.theme === undefined ? '' : `${parts.theme.accent} · from ${parts.theme.baseId}`;
    case 'scenes': {
      const scenes = parts.scenes;
      if (scenes === undefined) return '';
      return SCENE_KINDS.map(
        (kind) =>
          `${SCENE_NAMES[kind]}: ${BUILTIN_STYLES.get(scenes[kind].styleId)?.name ?? scenes[kind].styleId}`,
      ).join(' · ');
    }
    case 'timeline': {
      const timeline = parts.timeline;
      if (timeline === undefined) return '';
      return [
        slot('Player card', timeline.intro.playerCard),
        slot('Beatmap card', timeline.intro.beatmapCard),
        slot('Results', timeline.outro.results),
        `failure: ${timeline.failure.style}`,
        mixSummary(timeline.mix),
      ].join(' · ');
    }
    case 'tracks': {
      const tracks = parts.tracks;
      if (tracks === undefined) return '';
      const saved = [...tracks.video, ...tracks.audio].filter((track) => 'clips' in track);
      const clips = saved.reduce(
        (sum, track) => sum + ('clips' in track ? track.clips.length : 0),
        0,
      );
      const count = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;
      return [
        count(saved.length, 'track'),
        count(clips, 'clip'),
        count(tracks.groups.length, 'group'),
        count(tracks.links.length, 'link'),
      ].join(' · ');
    }
    case 'skin':
      return parts.skin === undefined
        ? ''
        : `${parts.skin.name} · dim ${Math.round(parts.skin.gameplay.backgroundDim * 100)}%`;
    case 'cursor':
      return parts.cursor === undefined ? '' : `${parts.cursor.auto.style} cursor`;
    case 'export': {
      const settings = parts.export;
      if (settings === undefined) return '';
      const { video } = settings;
      const encoder =
        video.encoder.kind === 'webcodecs'
          ? `built-in ${video.encoder.codec.toUpperCase()}`
          : `FFmpeg ${video.encoder.encoder}`;
      const blur = video.motionBlur.enabled ? `blur ${video.motionBlur.frames}` : 'no blur';
      return `${video.width}×${video.height} · ${video.fps} fps · ${encoder} · ${blur}`;
    }
    case 'thumb': {
      const thumb = parts.thumb;
      if (thumb === undefined) return '';
      const shown = thumb.elements.filter((element) => !element.hidden).length;
      const template = THUMBNAIL_TEMPLATES.find((entry) => entry.id === thumb.templateId);
      const from = template?.name ?? thumb.templateId;
      return `${shown} element${shown === 1 ? '' : 's'} shown · from ${from}`;
    }
    case 'youtube':
      return parts.youtube === undefined ? '' : 'Title and description templates';
  }
}

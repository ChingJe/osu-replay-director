/**
 * The parts of a layout preset in words: each part's title and a one-line summary of what the
 * layout preset has in it, for the import preview and the export dialog.
 */

import { BUILTIN_STYLES, SCENE_KINDS } from '@ord/core';
import type { LayoutPreset, LayoutPresetPart, SceneKind } from '@ord/core';
import { CARD_RULE_LIMITS } from '@ord/core/edit';
import type { CardRule, TimelineRules } from '@ord/core/edit';

export const PART_TITLES: Readonly<Record<LayoutPresetPart, string>> = {
  scenes: 'Scene cards',
  timeline: 'Intro, outro, failure & mix',
  tracks: 'Elements & tracks',
  skin: 'Skin & gameplay look',
  cursor: 'Auto cursor',
  export: 'Video export settings',
  thumb: 'Thumbnail style',
  youtube: 'YouTube title & description',
};

const SCENE_NAMES: Readonly<Record<string, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
};

function slot(name: string, value: Readonly<CardRule>): string {
  return `${name} ${value.enabled ? `${value.duration / 1000} s` : 'off'}`;
}

/** What is told of the cards a layout preset keeps shorter than the project has them; null for none. */
export function shortenedCardsText(cards: readonly SceneKind[]): string | null {
  if (cards.length === 0) return null;
  const names = cards.map((scene) => SCENE_NAMES[scene]).join(', ');
  return `Kept at ${CARD_RULE_LIMITS.max / 1000} s, the longest a layout preset can have a card: ${names}.`;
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
    case 'scenes': {
      const scenes = parts.scenes;
      if (scenes === undefined) return '';
      const nameOf = (styleId: string): string => BUILTIN_STYLES.get(styleId)?.name ?? styleId;
      return SCENE_KINDS.map(
        (kind) =>
          `${SCENE_NAMES[kind]}: ${scenes[kind].map((look) => nameOf(look.styleId)).join(', ')}`,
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
        : `${parts.skin.name} · cursor ${parts.skin.gameplay.cursorSize}×`;
    case 'cursor':
      return parts.cursor === undefined ? '' : `${parts.cursor.auto.style} cursor`;
    case 'export': {
      const settings = parts.export;
      if (settings === undefined) return '';
      const { video } = settings;
      const encoder =
        video.encoder.kind === 'webcodecs'
          ? `built-in ${video.encoder.codec.toUpperCase()}${video.encoder.hardware === 'software' ? ' (software)' : ''}`
          : `FFmpeg ${video.encoder.encoder}`;
      const blur = video.motionBlur.enabled ? `blur ${video.motionBlur.frames}` : 'no blur';
      return `${video.width}×${video.height} · ${video.fps} fps · ${encoder} · ${blur}`;
    }
    case 'thumb': {
      const thumb = parts.thumb;
      if (thumb === undefined) return '';
      const shown = thumb.layers.filter((layer) => !layer.hidden).length;
      const style = BUILTIN_STYLES.get(thumb.styleId)?.name ?? thumb.styleId;
      return `${style} · ${shown} layer${shown === 1 ? '' : 's'} shown`;
    }
    case 'youtube':
      return parts.youtube === undefined ? '' : 'Title and description templates';
  }
}

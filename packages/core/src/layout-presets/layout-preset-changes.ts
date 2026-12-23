/**
 * What a video's look changed of the layout preset it was made with, for the studio's line
 * "Modified from <layout preset>": each change in words, by part, with the value as saved and as it
 * is. Only the parts the layout preset has count: a part it lacks was never the layout preset's to change.
 */

import { cardClipsOf } from '../edit/card-look.ts';
import type { CardRule } from '../edit/rules.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { behindField } from '../scenes/card-behind.ts';
import { hiddenModsOf } from '../scenes/hidden-mods.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import { withoutKept } from '../styles/kept-options.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { LayoutPresetPart, LayoutPresetParts } from './layout-preset.ts';
import { sameData } from '../same-data.ts';
import { tracksChange } from './tracks-changes.ts';
import type { TracksContext } from './tracks-changes.ts';

export interface LayoutPresetChange {
  part: LayoutPresetPart;
  /** What changed, in English ("Player card"). */
  label: string;
  /**
   * As the layout preset has it, and as it is now, in words; `from` is empty when the change is only
   * told (`to`: "changed", "2 elements changed, 1 added").
   */
  from: string;
  to: string;
}

const SCENE_NAMES: Readonly<Record<SceneKind, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
};

const GAMEPLAY_NAMES: Readonly<Record<string, string>> = {
  cursorSize: 'Cursor size',
  automaticCursorSize: 'Automatic cursor size',
  hideHit300: 'Hide 300s',
  skipIntro: 'Skip the intro',
  ignoreBeatmapHitsounds: 'Ignore beatmap hit sounds',
  ignoreBeatmapColours: 'Ignore beatmap colours',
  ignoreBeatmapSkin: 'Ignore beatmap skin',
};

function words(value: unknown): string {
  if (typeof value === 'boolean') return value ? 'on' : 'off';
  return String(value);
}

function slot(value: Readonly<CardRule>): string {
  return value.enabled ? `${value.duration / 1000} s` : 'off';
}

/**
 * The changes of the layers of the thumbnail (`label`): how many were added, taken out and
 * changed, and whether their order changed.
 */
function elementsChange(
  part: LayoutPresetPart,
  label: string,
  before: readonly { readonly id: string }[],
  after: readonly { readonly id: string }[],
): LayoutPresetChange | null {
  const old = new Map(before.map((element) => [element.id, element]));
  const ids = new Set(after.map((element) => element.id));
  const added = after.filter((element) => !old.has(element.id)).length;
  const removed = before.filter((element) => !ids.has(element.id)).length;
  const changed = after.filter((element) => {
    const was = old.get(element.id);
    return was !== undefined && !sameData(was, element);
  }).length;
  const order = (list: readonly { readonly id: string }[]) =>
    list.filter((element) => old.has(element.id) && ids.has(element.id)).map((e) => e.id);
  const reordered = !sameData(order(before), order(after));
  if (added + removed + changed === 0 && !reordered) return null;
  const elements = (count: number): string => `${count} element${count === 1 ? '' : 's'}`;
  const told = [
    changed > 0 ? `${elements(changed)} changed` : null,
    added > 0 ? `${elements(added)} added` : null,
    removed > 0 ? `${elements(removed)} taken out` : null,
    reordered ? 'order changed' : null,
  ].filter((part) => part !== null);
  return { part, label, from: '', to: told.join(', ') };
}

/**
 * The changes from `saved` (a layout preset's parts) to `now` (the same parts of the look as it is),
 * in the order of the parts; empty when the look is the layout preset's. `registry` names the
 * styles; `tracks` says where the clips of the tracks are on this project's play (and, with the
 * time line, which kinds of card it has). Each card is compared with the look applying the layout
 * preset would give it, so a project is not modified by applying or saving, only by a card changed.
 */
export function layoutPresetChanges(
  saved: Readonly<LayoutPresetParts>,
  now: Readonly<LayoutPresetParts>,
  tracks: TracksContext,
  registry: StyleRegistry = BUILTIN_STYLES,
): LayoutPresetChange[] {
  const changes: LayoutPresetChange[] = [];
  const push = (part: LayoutPresetPart, label: string, from: unknown, to: unknown): void => {
    if (!sameData(from, to)) changes.push({ part, label, from: words(from), to: words(to) });
  };
  const styleName = (id: string): string => registry.get(id)?.name ?? id;
  if (saved.scenes !== undefined && now.scenes !== undefined) {
    for (const kind of SCENE_KINDS) {
      const was = saved.scenes[kind];
      const is = now.scenes[kind];
      // A built-in layout preset names only the options it sets; the project has every option.
      const completed = (choice: { styleId: string; options: unknown }): unknown => {
        const style = registry.get(choice.styleId);
        return style === undefined
          ? choice.options
          : resolveStoredOptions(style, choice.options).values;
      };
      // Each card, in time order, against the look applying the layout preset would give it
      // (the n-th look for the n-th card, the last for the cards past it). A kind with no card
      // on the time line compares nothing.
      const name = SCENE_NAMES[kind];
      const hasCards =
        tracks.timeline === undefined || cardClipsOf(tracks.timeline).some((c) => c.scene === kind);
      if (!hasCards) continue;
      for (const [n, after] of is.entries()) {
        const before = was[Math.min(n, was.length - 1)]!;
        const label = is.length > 1 ? `${name} ${n + 1}` : name;
        if (before.styleId !== after.styleId) {
          push('scenes', label, styleName(before.styleId), styleName(after.styleId));
        } else if (!sameData(completed(before), completed(after))) {
          changes.push({ part: 'scenes', label: `${label} options`, from: '', to: 'changed' });
        }
        if (!sameData(before.theme, after.theme)) {
          changes.push({ part: 'scenes', label: `${label} theme`, from: '', to: 'changed' });
        }
        // The skin of the mod icons, kept by name.
        if (before.skinName !== after.skinName) {
          changes.push({ part: 'scenes', label: `${label} mod icons`, from: '', to: 'changed' });
        }
        if (!sameData(hiddenModsOf(before.hiddenMods), hiddenModsOf(after.hiddenMods))) {
          changes.push({ part: 'scenes', label: `${label} hidden mods`, from: '', to: 'changed' });
        }
        if (
          before.behind !== undefined &&
          after.behind !== undefined &&
          !sameData(behindField(before.behind), behindField(after.behind))
        ) {
          const what = `${label} dimming and blur`;
          changes.push({ part: 'scenes', label: what, from: '', to: 'changed' });
        }
      }
    }
  }
  if (saved.timeline !== undefined && now.timeline !== undefined) {
    const before = saved.timeline;
    const after = now.timeline;
    push('timeline', 'Player card', slot(before.intro.playerCard), slot(after.intro.playerCard));
    push('timeline', 'Beatmap card', slot(before.intro.beatmapCard), slot(after.intro.beatmapCard));
    push('timeline', 'Results', slot(before.outro.results), slot(after.outro.results));
    push('timeline', 'Intro music', before.intro.music, after.intro.music);
    push('timeline', 'Outro music', before.outro.music, after.outro.music);
    push('timeline', 'Failure screen', before.failure.style, after.failure.style);
    // The failure effect's length and the transition at its end are told together, and so are
    // the four transitions of the cards: each is a kind and a length, too much for a line each.
    if (
      before.failure.effectMs !== after.failure.effectMs ||
      !sameData(before.failure.out, after.failure.out)
    ) {
      changes.push({ part: 'timeline', label: 'Failure timing', from: '', to: 'changed' });
    }
    if (!sameData(before.transitions, after.transitions)) {
      changes.push({ part: 'timeline', label: 'Card transitions', from: '', to: 'changed' });
    }
    const level = (db: number): string => `${db} dB`;
    const { gameplay: playBefore, master: masterBefore } = before.mix;
    const { gameplay: playAfter, master: masterAfter } = after.mix;
    push('timeline', 'Game sound level', level(playBefore.volumeDb), level(playAfter.volumeDb));
    push(
      'timeline',
      'Card music level',
      level(before.mix.cardMusic.volumeDb),
      level(after.mix.cardMusic.volumeDb),
    );
    push(
      'timeline',
      'Music level',
      level(playBefore.stems.musicDb),
      level(playAfter.stems.musicDb),
    );
    push(
      'timeline',
      'Hit sounds level',
      level(playBefore.stems.hitsoundsDb),
      level(playAfter.stems.hitsoundsDb),
    );
    push(
      'timeline',
      'Effects level',
      level(playBefore.stems.effectsDb),
      level(playAfter.stems.effectsDb),
    );
    push('timeline', 'Master volume', level(masterBefore.volumeDb), level(masterAfter.volumeDb));
    push('timeline', 'Normalise loudness', masterBefore.normalize, masterAfter.normalize);
    push('timeline', 'Target loudness', masterBefore.targetLufs, masterAfter.targetLufs);
  }
  if (saved.tracks !== undefined && now.tracks !== undefined) {
    const told = tracksChange(saved.tracks, now.tracks, tracks);
    if (told !== null)
      changes.push({ part: 'tracks', label: 'Elements & tracks', from: '', to: told });
  }
  if (saved.skin !== undefined && now.skin !== undefined) {
    push('skin', 'Skin', saved.skin.name, now.skin.name);
    for (const [key, label] of Object.entries(GAMEPLAY_NAMES)) {
      const read = (look: object) => (look as Record<string, unknown>)[key];
      push('skin', label, read(saved.skin.gameplay), read(now.skin.gameplay));
    }
  }
  if (saved.cursor !== undefined && now.cursor !== undefined) {
    const before = saved.cursor.auto;
    const after = now.cursor.auto;
    if (before.style !== after.style) push('cursor', 'Auto cursor', before.style, after.style);
    else if (!sameData(before, after)) {
      changes.push({
        part: 'cursor',
        label: 'Auto cursor options',
        from: '',
        to: 'changed',
      });
    }
  }
  if (saved.export !== undefined && now.export !== undefined) {
    const before = saved.export;
    const after = now.export;
    const size = (video: typeof before.video) => `${video.width}×${video.height}`;
    push('export', 'Resolution', size(before.video), size(after.video));
    push('export', 'Frame rate', before.video.fps, after.video.fps);
    push('export', 'Quality', before.video.quality, after.video.quality);
    const encoder = (video: typeof before.video) =>
      video.encoder.kind === 'webcodecs'
        ? `built-in ${video.encoder.codec}${video.encoder.hardware === 'software' ? ' (software only)' : ''}`
        : `FFmpeg ${video.encoder.encoder}`;
    push('export', 'Encoder', encoder(before.video), encoder(after.video));
    if (
      !sameData(before.video.encoder, after.video.encoder) &&
      encoder(before.video) === encoder(after.video)
    ) {
      changes.push({ part: 'export', label: 'Encoder options', from: '', to: 'changed' });
    }
    const blur = (video: typeof before.video) =>
      video.motionBlur.enabled ? `${video.motionBlur.frames} frames` : 'off';
    push('export', 'Motion blur', blur(before.video), blur(after.video));
    if (
      !sameData(before.video.motionBlur, after.video.motionBlur) &&
      blur(before.video) === blur(after.video)
    ) {
      changes.push({
        part: 'export',
        label: 'Motion blur shutter',
        from: '',
        to: 'changed',
      });
    }
    push('export', 'File name', before.fileNameTemplate, after.fileNameTemplate);
  }
  if (saved.thumb !== undefined && now.thumb !== undefined) {
    const before = saved.thumb;
    const after = now.thumb;
    if (before.styleId !== after.styleId) {
      push('thumb', 'Thumbnail style', styleName(before.styleId), styleName(after.styleId));
    } else if (!sameData(withoutKept(before.options), withoutKept(after.options))) {
      changes.push({ part: 'thumb', label: 'Thumbnail style options', from: '', to: 'changed' });
    }
    if (!sameData(before.theme, after.theme)) {
      changes.push({ part: 'thumb', label: 'Thumbnail theme', from: '', to: 'changed' });
    }
    if (before.skinName !== after.skinName) {
      changes.push({ part: 'thumb', label: 'Thumbnail mod icons', from: '', to: 'changed' });
    }
    if (before.styleHidden !== after.styleHidden) {
      push(
        'thumb',
        'Thumbnail style',
        before.styleHidden ? 'hidden' : 'shown',
        after.styleHidden ? 'hidden' : 'shown',
      );
    }
    const change = elementsChange('thumb', 'Thumbnail', before.layers, after.layers);
    if (change !== null) changes.push(change);
  }
  if (saved.youtube !== undefined && now.youtube !== undefined) {
    // Templates are long texts: told changed, not quoted.
    if (saved.youtube.title !== now.youtube.title) {
      changes.push({ part: 'youtube', label: 'YouTube title', from: '', to: 'changed' });
    }
    if (saved.youtube.description !== now.youtube.description) {
      changes.push({ part: 'youtube', label: 'YouTube description', from: '', to: 'changed' });
    }
  }
  return changes;
}

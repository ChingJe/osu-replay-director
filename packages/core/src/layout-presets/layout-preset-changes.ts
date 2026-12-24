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
import { madeMemory, orderChanged, recordingMemory } from './made-changes.ts';
import type { MadeChanges, MadeMemory } from './made-changes.ts';
import { ownOptions, tracksChange } from './tracks-changes.ts';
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
  automaticCursorSize: 'Follow circle size',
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
  memory: MadeMemory,
): LayoutPresetChange | null {
  const old = new Map(before.map((element) => [element.id, element]));
  const ids = new Set(after.map((element) => element.id));
  const made = (id: string, element: unknown): boolean =>
    memory.has(`${part}:layer:${id}`, () => element);
  const added = after.filter((e) => !old.has(e.id) && !made(e.id, e)).length;
  const removed = before.filter((e) => !ids.has(e.id) && !made(e.id, null)).length;
  const changed = after.filter((element) => {
    const was = old.get(element.id);
    return was !== undefined && !sameData(was, element) && !made(element.id, element);
  }).length;
  const order = after.map((element) => element.id);
  const reordered = orderChanged([...old.keys()], order, memory.order(`${part}:order`, order));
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
 * What differs still as it did when the project was made (`made`) is not a change either.
 */
export function layoutPresetChanges(
  saved: Readonly<LayoutPresetParts>,
  now: Readonly<LayoutPresetParts>,
  tracks: TracksContext,
  registry: StyleRegistry = BUILTIN_STYLES,
  made: MadeChanges | null = null,
): LayoutPresetChange[] {
  return compare(saved, now, tracks, registry, madeMemory(made));
}

/** What a project just made differs from the layout preset in, to be kept with it. */
export function madeChangesOf(
  saved: Readonly<LayoutPresetParts>,
  now: Readonly<LayoutPresetParts>,
  tracks: TracksContext,
  registry: StyleRegistry = BUILTIN_STYLES,
): MadeChanges {
  const { memory, made } = recordingMemory();
  compare(saved, now, tracks, registry, memory);
  return made;
}

function compare(
  saved: Readonly<LayoutPresetParts>,
  now: Readonly<LayoutPresetParts>,
  tracks: TracksContext,
  registry: StyleRegistry,
  memory: MadeMemory,
): LayoutPresetChange[] {
  const changes: LayoutPresetChange[] = [];
  /** A change that is only told, unless `content` is what the project was made with. */
  const told = (
    part: LayoutPresetPart,
    label: string,
    content: unknown,
    key = `${part}:${label}`,
  ): void => {
    if (!memory.has(key, () => content)) changes.push({ part, label, from: '', to: 'changed' });
  };
  const push = (
    part: LayoutPresetPart,
    label: string,
    from: unknown,
    to: unknown,
    key = `${part}:${label}`,
  ): void => {
    if (sameData(from, to) || memory.has(key, () => to)) return;
    changes.push({ part, label, from: words(from), to: words(to) });
  };
  const styleName = (id: string): string => registry.get(id)?.name ?? id;
  /**
   * A choice and the options under it, each remembered on its own: the options are told of a
   * choice that is the layout preset's or still as made. `content` names the choice too, so that
   * options set under another are not taken for the remembered ones.
   */
  const pick = (
    part: LayoutPresetPart,
    choice: {
      label: string;
      key?: string;
      from: string;
      to: string;
      show?: (of: string) => string;
    },
    options: { label: string; key?: string; same: boolean; content: () => unknown },
  ): void => {
    const { label, from, to, show = words, key = `${part}:${label}` } = choice;
    const optionsKey = options.key ?? `${part}:${options.label}`;
    if (from === to) {
      if (!options.same) told(part, options.label, options.content(), optionsKey);
      return;
    }
    // Both are asked whatever the first says, so that a recording keeps both.
    const choiceMade = memory.has(key, () => to);
    const optionsMade = memory.has(optionsKey, options.content);
    if (!choiceMade) changes.push({ part, label, from: show(from), to: show(to) });
    else if (!optionsMade) changes.push({ part, label: options.label, from: '', to: 'changed' });
  };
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
        // By place among the cards of the kind, not by the label, which a second card changes.
        const key = (what: string): string => `scenes:${kind}:${n}:${what}`;
        pick(
          'scenes',
          { label, key: key('style'), from: before.styleId, to: after.styleId, show: styleName },
          {
            label: `${label} options`,
            key: key('options'),
            same: sameData(completed(before), completed(after)),
            content: () => [
              after.styleId,
              ownOptions(completed(after) as Record<string, unknown>, after.styleId, registry),
            ],
          },
        );
        if (!sameData(before.theme, after.theme)) {
          told('scenes', `${label} theme`, after.theme, key('theme'));
        }
        // The skin of the mod icons, kept by name.
        if (before.skinName !== after.skinName) {
          told('scenes', `${label} mod icons`, after.skinName ?? null, key('icons'));
        }
        const hidden = hiddenModsOf(after.hiddenMods);
        if (!sameData(hiddenModsOf(before.hiddenMods), hidden)) {
          told('scenes', `${label} hidden mods`, hidden, key('hidden'));
        }
        if (
          before.behind !== undefined &&
          after.behind !== undefined &&
          !sameData(behindField(before.behind), behindField(after.behind))
        ) {
          const what = `${label} dimming and blur`;
          told('scenes', what, behindField(after.behind), key('behind'));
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
      const { effectMs, out } = after.failure;
      told('timeline', 'Failure timing', { effectMs, out });
    }
    if (!sameData(before.transitions, after.transitions)) {
      told('timeline', 'Card transitions', after.transitions);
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
    const to = tracksChange(saved.tracks, now.tracks, tracks, memory);
    if (to !== null) changes.push({ part: 'tracks', label: 'Elements & tracks', from: '', to });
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
    pick(
      'cursor',
      { label: 'Auto cursor', from: before.style, to: after.style },
      { label: 'Auto cursor options', same: sameData(before, after), content: () => after },
    );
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
    pick(
      'export',
      { label: 'Encoder', from: encoder(before.video), to: encoder(after.video) },
      {
        label: 'Encoder options',
        same: sameData(before.video.encoder, after.video.encoder),
        content: () => after.video.encoder,
      },
    );
    const blur = (video: typeof before.video) =>
      video.motionBlur.enabled ? `${video.motionBlur.frames} frames` : 'off';
    pick(
      'export',
      { label: 'Motion blur', from: blur(before.video), to: blur(after.video) },
      {
        label: 'Motion blur shutter',
        same: sameData(before.video.motionBlur, after.video.motionBlur),
        content: () => after.video.motionBlur,
      },
    );
    push('export', 'File name', before.fileNameTemplate, after.fileNameTemplate);
  }
  if (saved.thumb !== undefined && now.thumb !== undefined) {
    const before = saved.thumb;
    const after = now.thumb;
    pick(
      'thumb',
      { label: 'Thumbnail style', from: before.styleId, to: after.styleId, show: styleName },
      {
        label: 'Thumbnail style options',
        same: sameData(withoutKept(before.options), withoutKept(after.options)),
        content: () => [
          after.styleId,
          ownOptions(withoutKept(after.options), after.styleId, registry),
        ],
      },
    );
    if (!sameData(before.theme, after.theme)) told('thumb', 'Thumbnail theme', after.theme);
    if (before.skinName !== after.skinName) {
      told('thumb', 'Thumbnail mod icons', after.skinName ?? null);
    }
    if (before.styleHidden !== after.styleHidden) {
      push(
        'thumb',
        'Thumbnail style',
        before.styleHidden ? 'hidden' : 'shown',
        after.styleHidden ? 'hidden' : 'shown',
        'thumb:style hidden',
      );
    }
    const change = elementsChange('thumb', 'Thumbnail', before.layers, after.layers, memory);
    if (change !== null) changes.push(change);
  }
  if (saved.youtube !== undefined && now.youtube !== undefined) {
    // Templates are long texts: told changed, not quoted.
    const { title, description } = now.youtube;
    if (saved.youtube.title !== title) told('youtube', 'YouTube title', title);
    if (saved.youtube.description !== description) {
      told('youtube', 'YouTube description', description);
    }
  }
  return changes;
}

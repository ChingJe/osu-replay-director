/**
 * What a video's look changed of the layout preset it was made with, for the studio's line
 * "Modified from <layout preset>": each change in words, by part, with the value as saved and as it
 * is. Only the parts the layout preset has count: a part it lacks was never the layout preset's to change.
 */

import { cardClipsOf } from '../edit/card-look.ts';
import type { CardRule, GameplayMix } from '../edit/rules.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { builtInEncoder } from '../export/job.ts';
import type { GameplayLook, VideoSettings } from '../export/job.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { ofPlayer } from '../edit/two-plays-names.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { behindField } from '../scenes/card-behind.ts';
import { hiddenModsOf } from '../scenes/hidden-mods.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import { withoutKept } from '../styles/kept-options.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { LayoutPresetPart, LayoutPresetParts, SkinPart } from './layout-preset.ts';
import { sameData } from '../same-data.ts';
import { sameAsPreset } from '../theme/style-themes.ts';
import { comparedSinceMade, madeMemory, orderChanged, recordingMemory } from './made-changes.ts';
import type { MadeChanges, MadeKey, MadeMemory } from './made-changes.ts';
import { ownCursor, ownEncoder, ownMotionBlur, ownOptions, ownTheme } from './made-content.ts';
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

const GAMEPLAY_NAMES: Readonly<Record<keyof GameplayLook, string>> = {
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

type PlayLevel = 'gameplayVolume' | 'musicVolume' | 'hitSoundsVolume' | 'effectsVolume';
type LevelKey = 'cardMusicVolume' | PlayLevel | `2:${PlayLevel}`;

/** A card's length on a new time line, ms; null: it has none. */
const slot = (card: Readonly<CardRule>): number | null => (card.enabled ? card.duration : null);
const seconds = (ms: number | null): string => (ms === null ? 'off' : `${ms / 1000} s`);
const level = (db: number): string => `${db} dB`;
const shown = (hidden: boolean): string => (hidden ? 'hidden' : 'shown');

const size = ({ width, height }: Readonly<VideoSettings>) => ({ width, height });
const sizeWords = (of: ReturnType<typeof size>): string => `${of.width}×${of.height}`;

/** The encoder chosen, without the settings it has under it. */
const encoderChoice = ({ encoder }: Readonly<VideoSettings>) =>
  encoder.kind === 'webcodecs'
    ? builtInEncoder(encoder.codec, encoder.hardware)
    : { kind: encoder.kind, encoder: encoder.encoder };
const encoderWords = (of: ReturnType<typeof encoderChoice>): string =>
  of.kind === 'webcodecs'
    ? `built-in ${of.codec}${of.hardware === 'software' ? ' (software only)' : ''}`
    : `FFmpeg ${of.encoder}`;

/** The subframes a frame is blurred from; null: no motion blur. */
const blur = ({ motionBlur }: Readonly<VideoSettings>): number | null =>
  motionBlur.enabled ? motionBlur.frames : null;
const blurWords = (frames: number | null): string => (frames === null ? 'off' : `${frames} frames`);

/**
 * The changes of the layers of the thumbnail (`label`): how many were added, taken out and
 * changed, and whether their order changed.
 */
function elementsChange(
  part: 'thumb',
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
  const told = (part: LayoutPresetPart, key: MadeKey, label: string, content: unknown): void => {
    if (!memory.has(key, () => content)) changes.push({ part, label, from: '', to: 'changed' });
  };
  /** A change told as `show` words the values; what is remembered is the value, never the words. */
  const push = <T>(
    part: LayoutPresetPart,
    key: MadeKey,
    label: string,
    from: T,
    to: T,
    show: (value: T) => string = words,
  ): void => {
    if (sameData(from, to) || memory.has(key, () => to)) return;
    changes.push({ part, label, from: show(from), to: show(to) });
  };
  const ofTwo = now.timeline?.mix.others !== undefined || now.skin?.others !== undefined;
  const ofPlay = (of: '' | '2:', label: string): string =>
    ofTwo ? ofPlayer(tracks.players, of === '' ? 1 : 2, label) : label;
  const styleName = (id: string): string => registry.get(id)?.name ?? id;
  /**
   * A choice and the options under it, each remembered on its own: the options are told of a
   * choice that is the layout preset's or still as made. `content` names the choice too, so that
   * options set under another are not taken for the remembered ones.
   */
  const pick = <T>(
    part: LayoutPresetPart,
    choice: { label: string; key: MadeKey; from: T; to: T; show?: (of: T) => string },
    options: { label: string; key: MadeKey; same: boolean; content: () => unknown },
  ): void => {
    const { label, key, from, to, show = words } = choice;
    if (sameData(from, to)) {
      if (!options.same) told(part, options.key, options.label, options.content());
      return;
    }
    // Both are asked whatever the first says, so that a recording keeps both.
    const choiceMade = memory.has(key, () => to);
    const optionsMade = memory.has(options.key, options.content);
    if (!choiceMade) changes.push({ part, label, from: show(from), to: show(to) });
    else if (!optionsMade) changes.push({ part, label: options.label, from: '', to: 'changed' });
  };
  if (saved.scenes !== undefined && now.scenes !== undefined) {
    for (const kind of SCENE_KINDS) {
      const was = saved.scenes[kind];
      const is = now.scenes[kind];
      // A built-in layout preset names only the options it sets; the project has every option.
      const completed = (choice: {
        styleId: string;
        options: unknown;
      }): Record<string, unknown> => {
        const style = registry.get(choice.styleId);
        return style === undefined
          ? (choice.options as Record<string, unknown>)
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
        const key = <T extends string>(what: T) => `scenes:${kind}:${n}:${what}` as const;
        pick(
          'scenes',
          { label, key: key('style'), from: before.styleId, to: after.styleId, show: styleName },
          {
            label: `${label} options`,
            key: key('options'),
            same: sameData(...comparedSinceMade(completed(before), completed(after), memory)),
            content: () => [after.styleId, ownOptions(completed(after), after.styleId, registry)],
          },
        );
        if (!sameAsPreset(before.theme, after.theme)) {
          told('scenes', key('theme'), `${label} theme`, ownTheme(after.theme));
        }
        // The skin of the mod icons, kept by name.
        if (before.skinName !== after.skinName) {
          told('scenes', key('icons'), `${label} mod icons`, after.skinName ?? null);
        }
        const hidden = hiddenModsOf(after.hiddenMods);
        if (!sameData(hiddenModsOf(before.hiddenMods), hidden)) {
          told('scenes', key('hidden'), `${label} hidden mods`, hidden);
        }
        if (
          before.behind !== undefined &&
          after.behind !== undefined &&
          !sameData(behindField(before.behind), behindField(after.behind))
        ) {
          const what = `${label} dimming and blur`;
          told('scenes', key('behind'), what, behindField(after.behind));
        }
      }
    }
  }
  if (saved.timeline !== undefined && now.timeline !== undefined) {
    const before = saved.timeline;
    const after = now.timeline;
    push(
      'timeline',
      'timeline:playerCard',
      'Player card',
      slot(before.intro.playerCard),
      slot(after.intro.playerCard),
      seconds,
    );
    push(
      'timeline',
      'timeline:beatmapCard',
      'Beatmap card',
      slot(before.intro.beatmapCard),
      slot(after.intro.beatmapCard),
      seconds,
    );
    push(
      'timeline',
      'timeline:results',
      'Results',
      slot(before.outro.results),
      slot(after.outro.results),
      seconds,
    );
    push('timeline', 'timeline:introMusic', 'Intro music', before.intro.music, after.intro.music);
    push('timeline', 'timeline:outroMusic', 'Outro music', before.outro.music, after.outro.music);
    // The failure effect's length and the transition at its end are told together, and so are
    // the four transitions of the cards: each is a kind and a length, too much for a line each.
    if (
      before.failure.effectMs !== after.failure.effectMs ||
      !sameData(before.failure.out, after.failure.out)
    ) {
      const { effectMs, out } = after.failure;
      told('timeline', 'timeline:failureTiming', 'Failure timing', { effectMs, out });
    }
    if (!sameData(before.transitions, after.transitions)) {
      told('timeline', 'timeline:cardTransitions', 'Card transitions', after.transitions);
    }
    const { master: masterBefore } = before.mix;
    const { master: masterAfter } = after.mix;
    const pushLevel = (item: LevelKey, label: string, from: number, to: number): void =>
      push('timeline', `timeline:${item}`, label, from, to, level);
    const pushFader = (of: '' | '2:', was: GameplayMix, is: GameplayMix): void =>
      pushLevel(`${of}gameplayVolume`, ofPlay(of, 'Game sound level'), was.volumeDb, is.volumeDb);
    const pushStems = (of: '' | '2:', { stems: was }: GameplayMix, { stems: is }: GameplayMix) => {
      pushLevel(`${of}musicVolume`, ofPlay(of, 'Music level'), was.musicDb, is.musicDb);
      pushLevel(
        `${of}hitSoundsVolume`,
        ofPlay(of, 'Hit sounds level'),
        was.hitsoundsDb,
        is.hitsoundsDb,
      );
      pushLevel(`${of}effectsVolume`, ofPlay(of, 'Effects level'), was.effectsDb, is.effectsDb);
    };
    pushFader('', before.mix.gameplay, after.mix.gameplay);
    const [cards, cardsNow] = [before.mix.cardMusic.volumeDb, after.mix.cardMusic.volumeDb];
    pushLevel('cardMusicVolume', 'Card music level', cards, cardsNow);
    pushStems('', before.mix.gameplay, after.mix.gameplay);
    const [was, is] = [before.mix.others?.[0], after.mix.others?.[0]];
    if (was !== undefined && is !== undefined) {
      pushFader('2:', was, is);
      pushStems('2:', was, is);
    }
    push(
      'timeline',
      'timeline:masterVolume',
      'Master volume',
      masterBefore.volumeDb,
      masterAfter.volumeDb,
      level,
    );
    push(
      'timeline',
      'timeline:normalizeLoudness',
      'Normalise loudness',
      masterBefore.normalize,
      masterAfter.normalize,
    );
    push(
      'timeline',
      'timeline:targetLoudness',
      'Target loudness',
      masterBefore.targetLufs,
      masterAfter.targetLufs,
    );
  }
  if (saved.tracks !== undefined && now.tracks !== undefined) {
    const to = tracksChange(saved.tracks, now.tracks, tracks, memory);
    if (to !== null) changes.push({ part: 'tracks', label: 'Elements & tracks', from: '', to });
  }
  if (saved.skin !== undefined && now.skin !== undefined) {
    const pushSkin = (of: '' | '2:', had: Readonly<SkinPart>, has: Readonly<SkinPart>): void => {
      push('skin', `skin:${of}name`, ofPlay(of, 'Skin'), had.name, has.name);
      for (const key of Object.keys(GAMEPLAY_NAMES) as (keyof GameplayLook)[]) {
        // The intro is the video's, not a play's.
        if (of !== '' && key === 'skipIntro') continue;
        const label = GAMEPLAY_NAMES[key];
        const own = key === 'skipIntro' ? label : ofPlay(of, label);
        push('skin', `skin:${of}${key}`, own, had.gameplay[key], has.gameplay[key]);
      }
    };
    pushSkin('', saved.skin, now.skin);
    const [had, has] = [saved.skin.others?.[0], now.skin.others?.[0]];
    if (had !== undefined && has !== undefined) pushSkin('2:', had, has);
  }
  if (saved.cursor !== undefined && now.cursor !== undefined) {
    const before = saved.cursor.auto;
    const after = now.cursor.auto;
    pick(
      'cursor',
      { label: 'Auto cursor', key: 'cursor:style', from: before.style, to: after.style },
      {
        label: 'Auto cursor options',
        key: 'cursor:options',
        same: sameData(before, after),
        content: () => [after.style, ownCursor(after)],
      },
    );
  }
  if (saved.export !== undefined && now.export !== undefined) {
    const before = saved.export;
    const after = now.export;
    push(
      'export',
      'export:resolution',
      'Resolution',
      size(before.video),
      size(after.video),
      sizeWords,
    );
    push('export', 'export:frameRate', 'Frame rate', before.video.fps, after.video.fps);
    push('export', 'export:quality', 'Quality', before.video.quality, after.video.quality);
    pick(
      'export',
      {
        label: 'Encoder',
        key: 'export:encoder',
        from: encoderChoice(before.video),
        to: encoderChoice(after.video),
        show: encoderWords,
      },
      {
        label: 'Encoder options',
        key: 'export:encoderOptions',
        same: sameData(before.video.encoder, after.video.encoder),
        content: () => ownEncoder(after.video.encoder),
      },
    );
    pick(
      'export',
      {
        label: 'Motion blur',
        key: 'export:motionBlur',
        from: blur(before.video),
        to: blur(after.video),
        show: blurWords,
      },
      {
        label: 'Motion blur shutter',
        key: 'export:motionBlurOptions',
        same: sameData(before.video.motionBlur, after.video.motionBlur),
        content: () => ownMotionBlur(after.video.motionBlur),
      },
    );
    const [was, is] = [before.fileNameTemplate, after.fileNameTemplate];
    push('export', 'export:fileName', 'File name', was, is);
  }
  if (saved.thumb !== undefined && now.thumb !== undefined) {
    const before = saved.thumb;
    const after = now.thumb;
    pick(
      'thumb',
      {
        label: 'Thumbnail style',
        key: 'thumb:style',
        from: before.styleId,
        to: after.styleId,
        show: styleName,
      },
      {
        label: 'Thumbnail style options',
        key: 'thumb:styleOptions',
        same: sameData(
          ...comparedSinceMade(withoutKept(before.options), withoutKept(after.options), memory),
        ),
        content: () => [
          after.styleId,
          ownOptions(withoutKept(after.options), after.styleId, registry),
        ],
      },
    );
    if (!sameAsPreset(before.theme, after.theme)) {
      told('thumb', 'thumb:theme', 'Thumbnail theme', ownTheme(after.theme));
    }
    if (before.skinName !== after.skinName) {
      told('thumb', 'thumb:modIcons', 'Thumbnail mod icons', after.skinName ?? null);
    }
    if (before.styleHidden !== after.styleHidden) {
      const [was, is] = [before.styleHidden, after.styleHidden];
      push('thumb', 'thumb:styleHidden', 'Thumbnail style', was, is, shown);
    }
    const change = elementsChange('thumb', 'Thumbnail', before.layers, after.layers, memory);
    if (change !== null) changes.push(change);
  }
  if (saved.youtube !== undefined && now.youtube !== undefined) {
    // Templates are long texts: told changed, not quoted.
    const { title, description } = now.youtube;
    if (saved.youtube.title !== title) told('youtube', 'youtube:title', 'YouTube title', title);
    if (saved.youtube.description !== description) {
      told('youtube', 'youtube:description', 'YouTube description', description);
    }
  }
  return changes;
}

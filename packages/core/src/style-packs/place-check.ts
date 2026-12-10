/**
 * Whether a card's style draws the play's place on the map (`PlaceCheck.drawsPlace`): the card is
 * drawn at two moments (once its entrance is done, and just before it leaves) with the place
 * worked out as none, 1, 2, 50 and 10,000; when all the frames of a moment are the same, the
 * style does not draw the place for this play. It is one test for every card style, built in or
 * installed, that follows the style's own conditions (an option that turns the best scores off, a
 * play without the website's data, Auto…) instead of a list of them. The inspector greys the
 * settings that only decide the place with it.
 *
 * What the frames are made from is what the card is drawn from: the style's pack, its parameters,
 * the theme, the play's data and the card's own player values and best scores. The place the card
 * is given replaces any place typed for it, and a place typed for it is never a filter. The answer
 * is kept for the same inputs (a bounded number of them); the text is measured without fonts
 * (`ESTIMATED_MEASURER`), which all the frames share. It tells whether a place would be drawn if
 * there were one: a style that draws a place with no test of the website's data or of Auto is
 * taken to draw it for those plays too.
 */

import { sceneDataForCard } from '../scenes/player-values.ts';
import type { CardChanges } from '../scenes/player-values.ts';
import type { SceneData } from '../scenes/scene-data.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { ESTIMATED_MEASURER } from './run/estimated-measurer.ts';
import { FrameScope } from './run/frame-scope.ts';
import { evaluateFrame } from './run/frame.ts';
import { compilePack } from './run/program.ts';
import type { PackProgram } from './run/program.ts';
import { scenePlayData } from './run/scene-play.ts';
import { sceneValues } from './run/scene-values.ts';
import { themeValues } from './run/theme-values.ts';
import { colourOfHex } from './run/values.ts';
import type { Value } from './run/values.ts';
import { sceneClock, sceneTimingOf } from './scene-timing.ts';
import type { SceneTiming, StylePackManifest } from './types.ts';

/** The frame a scene's pack is drawn in, reference pixels. */
const FRAME = { width: 1920, height: 1080 } as const;

/**
 * The places the card is drawn with: none, the first two, one in the middle and one far down. A
 * style that draws "a place" without telling 1 from 2 (a medal, a Top 10 badge, a text shown only
 * above 100) differs somewhere among them.
 */
const PLACES: readonly (number | null)[] = [null, 1, 2, 50, 10_000];

/** How many answers (and compiled packs) are kept. */
const KEPT = 64;

/** What the check is made from. */
export interface PlaceCheckInput {
  /** The card's pack; `key` names exactly this pack (its hash, or its id for a built-in one). */
  readonly pack: {
    readonly key: string;
    readonly manifest: StylePackManifest & { readonly scene: SceneTiming };
  };
  /** The pack's parameters as the renderer fills them in, by key. */
  readonly params: ReadonlyMap<string, Value>;
  readonly theme: Readonly<ComponentTheme>;
  /** The play's scene data, which is not changed; the card's own values are `own`. */
  readonly data: SceneData;
  /** The card's own player values and best scores. */
  readonly own: Readonly<CardChanges>;
}

/** The numbers that name the scene data objects the answers are kept for. */
const DATA_IDS = new WeakMap<SceneData, number>();
let dataMade = 0;

function dataIdOf(data: SceneData): number {
  let id = DATA_IDS.get(data);
  if (id === undefined) {
    id = dataMade++;
    DATA_IDS.set(data, id);
  }
  return id;
}

/** Keeps `entries` to at most `KEPT`, dropping the oldest. */
function remember<T>(entries: Map<string, T>, key: string, value: T): void {
  if (entries.size >= KEPT) entries.delete(entries.keys().next().value!);
  entries.set(key, value);
}

export class PlaceCheck {
  /** How many answers were worked out (an answer for inputs it kept is not counted again). */
  evaluations = 0;
  private readonly answers = new Map<string, boolean>();
  private readonly programs = new Map<string, PackProgram>();

  /**
   * Whether the card draws the play's place. A card that cannot be drawn is taken to draw it: the
   * settings are only greyed out for what is known to change nothing.
   */
  drawsPlace(input: Readonly<PlaceCheckInput>): boolean {
    const { pack, params, theme, data, own } = input;
    const key = JSON.stringify([
      pack.key,
      [...params],
      theme,
      dataIdOf(data),
      // The place is replaced in every frame, so a typed one decides nothing.
      own.player === undefined ? null : { ...own.player, place: undefined },
      own.topPlays ?? null,
    ]);
    let answer = this.answers.get(key);
    if (answer === undefined) {
      this.evaluations++;
      try {
        answer = this.framesDiffer(input);
      } catch {
        answer = true;
      }
      remember(this.answers, key, answer);
    }
    return answer;
  }

  private programOf(pack: PlaceCheckInput['pack']): PackProgram {
    let program = this.programs.get(pack.key);
    if (program === undefined) {
      program = compilePack(pack.manifest);
      remember(this.programs, pack.key, program);
    }
    return program;
  }

  private framesDiffer(input: Readonly<PlaceCheckInput>): boolean {
    const { pack, params, theme, data, own } = input;
    const program = this.programOf(pack);
    const timing = sceneTimingOf(pack.manifest);
    // A clip as long as the card's natural length: the pack's time is the clip's.
    const clock = sceneClock(timing, timing.settle, timing.natural);
    const { box } = pack.manifest;
    // Where the card is looked at: once its entrance is done, and just before it leaves (a style
    // may show the place only late, or its `settle` may say nothing of what it animates).
    const moments = [timing.settle, Math.max(timing.settle, clock.exitAt - 1)];
    const frames = (place: number | null): string[] => {
      const shown = sceneDataForCard(data, { ...own, player: { ...own.player, place } });
      const values = sceneValues(shown);
      return moments.map((time) => {
        values.set('scene.time', time);
        values.set('scene.length', clock.length);
        const scope = new FrameScope(program.vars);
        scope.values = values;
        scope.params = params as Map<string, Value>;
        scope.theme = themeValues(theme);
        scope.fonts = theme.fonts;
        scope.box = {
          width: Math.max(FRAME.width, box.minWidth ?? 0),
          height: Math.max(FRAME.height, box.minHeight ?? 0),
        };
        scope.time = time;
        scope.play = scenePlayData(clock.exitAt);
        scope.beginFrame();
        return JSON.stringify(
          evaluateFrame(program, scope, ESTIMATED_MEASURER, {
            colour: colourOfHex(theme.colours.text)!,
            font: 'body',
            size: 16,
            weight: 400,
          }),
        );
      });
    };
    const [first, ...others] = PLACES;
    const base = frames(first!);
    return others.some((place) => frames(place).some((frame, at) => frame !== base[at]));
  }
}

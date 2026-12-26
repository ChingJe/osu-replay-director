/**
 * Every built-in card as `Exit: Fade` draws it: the card as a whole (`cardLook`) and its frame
 * tree, at moments of clips of three lengths.
 */

import { CARD_MANIFESTS } from '../../core/src/style-packs/builtin/cards/index.ts';
import { CARD_LOOKS } from '../../core/src/style-packs/builtin/cards/tokens.ts';
import { OFFLINE, ONLINE } from '../../core/src/style-folders/card-states.ts';
import { compilePack } from '../../core/src/style-packs/run/program.ts';
import { ESTIMATED_MEASURER } from '../../core/src/style-packs/run/estimated-measurer.ts';
import { evaluateFrame } from '../../core/src/style-packs/run/frame.ts';
import { FrameScope } from '../../core/src/style-packs/run/frame-scope.ts';
import { paramValues } from '../../core/src/style-packs/run/param-values.ts';
import { scenePlayData } from '../../core/src/style-packs/run/scene-play.ts';
import { sceneValues } from '../../core/src/style-packs/run/scene-values.ts';
import { themeValues } from '../../core/src/style-packs/run/theme-values.ts';
import { colourOfHex } from '../../core/src/style-packs/run/values.ts';
import { sceneClock, sceneTimingOf } from '../../core/src/style-packs/scene-timing.ts';
import type { StylePackManifest } from '../../core/src/style-packs/types.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';
import { cardLook } from '../src/scenes/scene-timing.ts';

export { CARD_MANIFESTS };

/** Shorter than any card's entrance and exit together. */
const SHORT_MS = 900;

export const lengthsOf = (manifest: StylePackManifest): number[] => [
  manifest.scene!.natural,
  SHORT_MS,
  3 * manifest.scene!.natural,
];

/** The frames of the first and the last second at `fps`, and three moments between them. */
export function momentsOf(length: number, fps: number): number[] {
  const second = Array.from({ length: fps + 1 }, (_, i) => (i * 1000) / fps);
  const between = [0.3, 0.5, 0.7].map((share) => share * length);
  const last = second.map((time) => length - 1000 + time);
  return [...second, ...between, ...last].filter((time) => time >= 0 && time <= length);
}

export function cardDrawer(manifest: StylePackManifest) {
  const look = CARD_LOOKS.find(({ id }) => id === lookOfPack(manifest.id))!;
  const program = compilePack(manifest);
  const params = paramValues(manifest, { exit: 'fade' }, look.theme);
  const theme = themeValues(look.theme);
  const timing = sceneTimingOf({ ...manifest, scene: manifest.scene! }, params);
  // The player card has another layout without the website.
  const states = manifest.type === 'playerCard' ? [ONLINE, OFFLINE] : [ONLINE];
  const scopes = states.map((data) => {
    const scope = new FrameScope(program.vars);
    scope.values = sceneValues(data, null, []);
    scope.params = params;
    scope.theme = theme;
    scope.box = manifest.box;
    return scope;
  });
  return (time: number, length: number): string => {
    const clock = sceneClock(timing, time, length);
    const frames = scopes.map((scope) => {
      scope.values.set('scene.time', clock.time);
      scope.values.set('scene.length', clock.length);
      scope.time = clock.time;
      scope.play = scenePlayData(clock);
      scope.beginFrame();
      return evaluateFrame(program, scope, ESTIMATED_MEASURER, {
        colour: colourOfHex('#ffffff')!,
        font: 'body',
        size: 16,
        weight: 400,
      });
    });
    const fadeMs = timing.fade ? timing.out : 0;
    const whole = cardLook({ inMs: timing.in, outMs: fadeMs }, time, length);
    return JSON.stringify([whole, frames]);
  };
}

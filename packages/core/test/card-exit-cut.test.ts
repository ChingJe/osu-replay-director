import { describe, expect, it } from 'vitest';
import type { EditTimeline, SceneClip } from '../src/edit/edit-timeline.ts';
import { paramValues } from '../src/style-packs/run/param-values.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { sceneClock, sceneTimingOf } from '../src/style-packs/scene-timing.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { EXITING_CARDS, exitsOf } from './card-exit-fixtures.ts';
import { lookOfCard } from './card-fixtures.ts';
import { scene, timeline, videoTrack } from './edit-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';
import { FRAME, input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

const START = 2000;
const LENGTH = 6000;

const card = (id: string, start: number, duration: number, exit: string): SceneClip =>
  scene(id, start, duration, {
    scene: 'results',
    styleId: 'builtin:results.arc',
    options: { exit },
  });

const whole = (exit: string, length = LENGTH): EditTimeline =>
  timeline({ video: [videoTrack('main', [card('r', START, length, exit)])] });

const cutAt = (exit: string, at: number): EditTimeline =>
  ok(whole(exit), { op: 'split', clips: ['r'], at: START + at, alone: false }).timeline;

const cutInThree = (exit: string): EditTimeline => {
  const two = cutAt(exit, 2000);
  const later = piecesOf(two)[1]!.id;
  return ok(two, { op: 'split', clips: [later], at: START + 4000, alone: false }).timeline;
};

const piecesOf = (value: EditTimeline) => value.video[0]!.clips as SceneClip[];

const manifest = EXITING_CARDS.find(({ id }) => id === 'builtin:results.arc')!;

/** What the card's style is run with at every frame the card is on. */
function clocks(value: EditTimeline, exit: string, from = START, to = START + LENGTH) {
  const params = paramValues(manifest, { exit }, lookOfCard(manifest.id).theme);
  const timing = sceneTimingOf({ ...manifest, scene: manifest.scene! }, params);
  const planned = input(value);
  const shown: { time: number; length: number; exitAt: number; leaving: boolean }[] = [];
  for (let at = from; at < to - FRAME / 2; at += FRAME) {
    const layer = ofKind(layersAt(planned, at), 'scene')[0]!;
    const length = layer.timedLength ?? layer.sceneDuration;
    const clock = sceneClock(timing, layer.sceneTime, length);
    shown.push({
      time: clock.time,
      length: clock.length,
      exitAt: clock.exitAt,
      leaving: clock.time >= clock.exitAt,
    });
  }
  return shown;
}

describe('a card that leaves by itself, cut in two', () => {
  const owns = exitsOf(manifest)
    .map(({ value }) => value)
    .filter((value) => value !== 'fade');

  // A first piece shorter than the card's natural length, one longer, and one near its end.
  it.each([1000, 4000, LENGTH - 1000])('plays as the whole card at every frame (%i ms)', (at) => {
    for (const exit of owns) {
      expect(clocks(cutAt(exit, at), exit)).toEqual(clocks(whole(exit), exit));
    }
  });

  it('plays as the whole card when it is cut into three', () => {
    for (const exit of owns) {
      expect(piecesOf(cutInThree(exit))).toHaveLength(3);
      expect(clocks(cutInThree(exit), exit)).toEqual(clocks(whole(exit), exit));
    }
  });

  /** The first piece of `changed`, `end` ms long, is drawn as that much of the whole card. */
  const playsOn = (exit: string, changed: EditTimeline, end: number) => {
    const first = clocks(changed, exit, START, START + end);
    expect(first).toEqual(clocks(whole(exit), exit, START, START + end));
  };

  it('goes on into a later piece with a look and an Exit of its own', () => {
    for (const exit of owns) {
      const changed = cutAt(exit, 4000);
      const second = piecesOf(changed)[1]!;
      second.styleId = 'builtin:results.block';
      second.options = { exit: 'fade' };
      playsOn(exit, changed, 4000);
    }
  });

  it('goes on into a later piece that was moved to another track', () => {
    for (const exit of owns) {
      const moved = cutAt(exit, 4000);
      moved.video.push(videoTrack('above', [piecesOf(moved).pop()!]));
      playsOn(exit, moved, 4000);
    }
  });

  /** The first piece of what `made` gives, `end` ms long, leaves as a card of that length. */
  const leaves = (made: (exit: string) => EditTimeline, end: number) => {
    for (const exit of owns) {
      const first = clocks(made(exit), exit, START, START + end);
      expect(first).toEqual(clocks(whole(exit, end), exit, START, START + end));
      expect(first.some(({ leaving }) => leaving)).toBe(true);
    }
  };

  it('leaves at the end of its first piece once the pieces are pulled apart', () => {
    leaves((exit) => {
      const apart = cutAt(exit, 4000);
      piecesOf(apart)[1]!.start += 1000;
      return apart;
    }, 4000);
  });

  it('leaves at the end of its first piece when the later one is not on screen', () => {
    leaves((exit) => {
      const disabled = cutAt(exit, 4000);
      piecesOf(disabled)[1]!.disabled = true;
      return disabled;
    }, 4000);
    leaves((exit) => {
      const hidden = cutAt(exit, 4000);
      hidden.video.push({ ...videoTrack('off', [piecesOf(hidden).pop()!]), disabled: true });
      return hidden;
    }, 4000);
  });

  it('leaves at the end of its first piece when the middle one of three is disabled', () => {
    leaves((exit) => {
      const three = cutInThree(exit);
      piecesOf(three)[1]!.disabled = true;
      return three;
    }, 2000);
  });

  it('leaves at the end of its clip when another card follows', () => {
    // The card after it is longer, and starts from its own beginning.
    const followed = (exit: string) =>
      timeline({
        video: [
          videoTrack('main', [
            card('r', START, 4000, exit),
            card('next', START + 4000, 9000, exit),
          ]),
        ],
      });
    leaves(followed, 4000);
  });

  it('leaves at the end of its clip when the card that follows is of another scene', () => {
    leaves((exit) => {
      const other = cutAt(exit, 4000);
      Object.assign(piecesOf(other)[1]!, {
        scene: 'playerCard',
        styleId: 'builtin:playerCard.arc',
      });
      return other;
    }, 4000);
  });
});

describe('a card that fades out, cut in two', () => {
  it('fades out at the end of each piece, as a card of that length', () => {
    const first = clocks(cutAt('fade', 4000), 'fade', START, START + 4000);
    expect(first).toEqual(clocks(whole('fade', 4000), 'fade', START, START + 4000));
    expect(first.some(({ leaving }) => leaving)).toBe(true);
  });

  it('keeps to its pieces in an installed style, which the built-in ones do not have', () => {
    const result = validateStylePack(
      {
        ...minimalPack(),
        id: 'test:results.plain',
        type: 'results',
        box: { width: 1920, height: 1080, resize: 'scale' },
        place: { x: 0, y: 0 },
        scene: { natural: 4000 },
        root: [{ type: 'text', text: '{player.name}', size: 40 }],
      },
      ['style.json'],
    );
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    const { manifest: installed, needs } = result.pack;
    const styles = registryWithPacks(BUILTIN_STYLES, [
      packStyleDefinition(installed, needs, 'a'.repeat(64)),
    ]);
    const cut = cutAt('fade', 4000);
    for (const piece of piecesOf(cut)) {
      piece.styleId = 'test:results.plain';
      piece.options = {};
    }
    const layer = ofKind(layersAt(input(cut, { styles }), START + 1000), 'scene')[0]!;
    expect(layer.sceneDuration).toBe(4000);
    expect(layer.timedLength).toBeUndefined();
  });
});

// A storyboard that asks for the skin's pictures (`UseSkinSprites: 1`): its facts say so, its
// clips keep a skin of their own (seeded from the playfield clip under them) that counts toward
// the skin limit, and a storyboard that does not ask for them has clips exactly as before.
import { onePlay } from '../src/edit/plays.ts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import {
  clipHasSkin,
  clipSkinOf,
  skinClipsOf,
  skinEnvironmentsOf,
  withStoryboardSkins,
} from '../src/edit/clip-skins.ts';
import type { EditTimeline, PlayfieldClip, StoryboardClip } from '../src/edit/edit-timeline.ts';
import { storyboardClip } from '../src/edit/media-clips.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import type { ProjectMediaParams } from '../src/edit/project-media.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { decodeStoryboard } from '../src/storyboard/decode.ts';
import { storyboardContents } from '../src/storyboard/parts.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { FACTS, facts, gameplay, timeline, videoTrack } from './edit-fixtures.ts';
import { input, layersAt, ofKind } from './edit-plan-fixtures.ts';
import { CTX, clipOf, ok, problemOf, refused } from './edit-ops-fixtures.ts';

const osu = (general: string[], events: string[]): string =>
  `osu file format v14\n\n[General]\n${general.join('\n')}\n\n[Events]\n${events.join('\n')}\n`;

const PICTURE = ['Sprite,Foreground,Centre,"sb/a.png",0,0', ' F,0,0,1000,1'];

describe('storyboardContents and UseSkinSprites', () => {
  it('says so only for a storyboard that asks for the skin and has pictures', () => {
    const asks = storyboardContents(decodeStoryboard(osu(['UseSkinSprites: 1'], PICTURE)));
    expect(asks).toEqual({ back: true, front: false, samples: [], skinSprites: true });
    // Without the line, or with it off, the contents are what they always were.
    for (const general of [[], ['UseSkinSprites: 0']]) {
      expect(storyboardContents(decodeStoryboard(osu(general, PICTURE)))).toEqual({
        back: true,
        front: false,
        samples: [],
      });
    }
    // Samples alone draw no picture: nothing to look up in a skin.
    const sounds = storyboardContents(
      decodeStoryboard(osu(['UseSkinSprites: 1'], ['Sample,500,0,"boom.wav",80'])),
    );
    expect(sounds).not.toHaveProperty('skinSprites');
  });
});

const PARAMS: ProjectMediaParams = {
  cards: builtinSceneChoices(),
  rules: DEFAULT_TIMELINE_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};

function project(): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });
}

function withStoryboard(storyboard: NonNullable<PlayFacts['storyboard']>) {
  return { ...CTX, facts: onePlay(facts({}, { storyboard })) };
}

function placed(value: EditTimeline, storyboard: NonNullable<PlayFacts['storyboard']>) {
  return ok(
    value,
    {
      op: 'placeMedia',
      item: { kind: 'project', item: 'storyboard' },
      at: 10_000,
      track: null,
      params: PARAMS,
    },
    withStoryboard(storyboard),
  ).timeline;
}

const storyboardsOf = (value: EditTimeline): StoryboardClip[] =>
  value.video.flatMap((track) =>
    track.clips.filter((clip): clip is StoryboardClip => clip.kind === 'storyboard'),
  );

describe('placing a storyboard that asks for the skin', () => {
  it('gives each part the skin and switch of the playfield clip under it', () => {
    const base = project();
    const play = base.video
      .flatMap((track) => track.clips)
      .find((clip): clip is PlayfieldClip => clip.kind === 'playfield')!;
    const changed = ok(base, {
      op: 'setPlayfieldLook',
      clips: [play.id],
      patch: { skinId: 'builtin:neon', ignoreBeatmapSkin: true },
    }).timeline;
    const clips = storyboardsOf(
      placed(changed, { back: true, front: true, samples: [], skinSprites: true }),
    );
    expect(clips).toHaveLength(2);
    for (const clip of clips) {
      expect(clip).toMatchObject({ skinId: 'builtin:neon', ignoreBeatmapSkin: true });
    }
  });

  it('keeps the clips of any other storyboard as they were, with no skin', () => {
    const clips = storyboardsOf(placed(project(), { back: true, front: true, samples: [] }));
    expect(clips).toHaveLength(2);
    for (const clip of clips) {
      expect(clip).not.toHaveProperty('skinId');
      expect(clip).not.toHaveProperty('ignoreBeatmapSkin');
    }
  });
});

function skinned(id: string, start: number, skinId: string, ignoreBeatmapSkin = false) {
  return {
    id,
    ...storyboardClip(start, 5000, 0, 0.5, 'back', { skinId, ignoreBeatmapSkin }),
  } as StoryboardClip;
}

describe('the skin of a storyboard clip', () => {
  it('is checked: a library id and a switch, both or neither', () => {
    const value = (clip: StoryboardClip) => timeline({ video: [videoTrack('s', [clip])] });
    expect(problemOf(value(skinned('a', 0, 'builtin:neon')))).toBeNull();
    expect(problemOf(value({ ...skinned('a', 0, 'builtin:neon'), skinId: 'neon' }))).not.toBeNull();
    const { ignoreBeatmapSkin: _switch, ...noSwitch } = skinned('a', 0, 'builtin:neon');
    expect(problemOf(value(noSwitch as StoryboardClip))).not.toBeNull();
    const { skinId: _skin, ...noSkin } = skinned('a', 0, 'builtin:neon');
    expect(problemOf(value(noSkin as StoryboardClip))).not.toBeNull();
  });

  it('is a skin of its own only when the clip keeps one', () => {
    const plain = { id: 'p', ...storyboardClip(0, 5000, 0, 0.5) } as StoryboardClip;
    expect(clipHasSkin(plain, 'horizontal')).toBe(false);
    expect(clipSkinOf(plain, 'horizontal')).toBeNull();
    const clip = skinned('a', 0, 'builtin:neon', true);
    expect(clipHasSkin(clip, 'horizontal')).toBe(true);
    expect(clipSkinOf(clip, 'horizontal')).toEqual({
      skinId: 'builtin:neon',
      ignoreBeatmapSkin: true,
    });
    const value = timeline({ video: [videoTrack('s', [plain, clip])] });
    expect(skinClipsOf(value).map((each) => each.id)).toEqual(['a']);
  });

  it('counts toward the limit, but loads no skin pictures or renderer of its own', () => {
    const value = timeline({
      video: [
        videoTrack('playfield', [gameplay('g', 0, 0, 10_000)]),
        videoTrack('s', [skinned('a', 0, 'builtin:neon', true), skinned('b', 0, 'builtin:neon')]),
      ],
    });
    const environments = skinEnvironmentsOf(value, 'horizontal');
    expect(environments.all.map((each) => [each.skinId, each.ignoreBeatmapSkin])).toEqual([
      [gameplay('x', 0, 0, 1).look.skinId, false],
      ['builtin:neon', true],
      ['builtin:neon', false],
    ]);
    expect(environments.drawn).toHaveLength(1);
    expect(environments.elementsOnly).toEqual([]);
    expect(environments.of(clipOf(value, 'a')!)).toMatchObject({
      skinId: 'builtin:neon',
      ignoreBeatmapSkin: true,
    });
    // One that has the playfield's skin and switch takes the playfield's environment.
    const same = timeline({
      video: [
        videoTrack('playfield', [gameplay('g', 0, 0, 10_000)]),
        videoTrack('s', [skinned('a', 0, gameplay('x', 0, 0, 1).look.skinId)]),
      ],
    });
    expect(skinEnvironmentsOf(same, 'horizontal').all).toHaveLength(1);
  });

  it('is changed by the skin edit, and refused for a clip that keeps none', () => {
    const plain = { id: 'p', ...storyboardClip(0, 5000, 0, 0.5) } as StoryboardClip;
    const value = timeline({
      video: [videoTrack('s', [skinned('a', 0, 'builtin:flat')]), videoTrack('t', [plain])],
    });
    const changed = ok(value, {
      op: 'setClipSkin',
      clips: ['a'],
      skinId: 'builtin:neon',
      ignoreBeatmapSkin: true,
    }).timeline;
    expect(clipOf(changed, 'a')).toMatchObject({
      skinId: 'builtin:neon',
      ignoreBeatmapSkin: true,
    });
    expect(refused(value, { op: 'setClipSkin', clips: ['p'], skinId: 'builtin:neon' })).toMatch(
      /has no skin/,
    );
  });

  it('is given to its layer of the plan; a clip without one gives none', () => {
    const plain = { id: 'p', ...storyboardClip(0, 5000, 0, 0.5) } as StoryboardClip;
    const value = timeline({
      video: [videoTrack('s', [skinned('a', 0, 'builtin:neon', true)]), videoTrack('t', [plain])],
    });
    const layers = ofKind(layersAt(input(value), 1000), 'storyboard');
    expect(layers.find((layer) => layer.clipId === 'a')).toMatchObject({
      skin: { skinId: 'builtin:neon', ignoreBeatmapSkin: true },
    });
    expect(layers.find((layer) => layer.clipId === 'p')).not.toHaveProperty('skin');
  });

  it('has the Skin and Ignore beatmap skin rows only when the clip keeps a skin', () => {
    const plain = { id: 'p', ...storyboardClip(0, 5000, 0, 0.5) } as StoryboardClip;
    const clip = skinned('a', 0, 'builtin:flat');
    const properties = clipProperties(BUILTIN_STYLES);
    for (const id of ['skin', 'skin:ignoreBeatmapSkin']) {
      const property = properties.find((each) => each.id === id)!;
      expect(property.owners).toContain('storyboard');
      expect(property.owners).toContain('storyboardFront');
      expect(property.applies(clip, BUILTIN_STYLES, 'horizontal'), id).toBe(true);
      expect(property.applies(plain, BUILTIN_STYLES, 'horizontal'), id).toBe(false);
    }
  });
});

describe('opening a project whose storyboard clips have no skin yet', () => {
  const playfield = () => videoTrack('playfield', [gameplay('g', 0, 1000, 10_000)]);
  const plain = (id: string) => ({ id, ...storyboardClip(0, 5000, 0, 0.5) }) as StoryboardClip;

  it('gives each the skin and switch of the first playfield clip, once', () => {
    const stored = timeline({
      video: [playfield(), videoTrack('s', [plain('p'), skinned('a', 6000, 'builtin:neon', true)])],
    });
    const read = withStoryboardSkins(stored, true);
    const { skinId, ignoreBeatmapSkin } = gameplay('x', 0, 0, 1).look;
    expect(clipOf(read, 'p')).toMatchObject({ skinId, ignoreBeatmapSkin });
    // One that keeps a skin keeps its own.
    expect(clipOf(read, 'a')).toMatchObject({ skinId: 'builtin:neon', ignoreBeatmapSkin: true });
    expect(clipOf(stored, 'p')).not.toHaveProperty('skinId');
    // Read again, nothing is missing: the same time line.
    expect(withStoryboardSkins(read, true)).toBe(read);
  });

  it('leaves them without one when the storyboard does not ask for the skin', () => {
    const stored = timeline({ video: [playfield(), videoTrack('s', [plain('p')])] });
    expect(withStoryboardSkins(stored, false)).toBe(stored);
  });

  it('then draws them with their own skin, whatever the playfield is changed to', () => {
    const read = withStoryboardSkins(
      timeline({ video: [playfield(), videoTrack('s', [plain('p')])] }),
      true,
    );
    const layerOf = (value: EditTimeline) =>
      ofKind(layersAt(input(value), 1000), 'storyboard').find((layer) => layer.clipId === 'p');
    const before = layerOf(read);
    expect(before).toHaveProperty('skin');
    const changed = ok(read, {
      op: 'setClipSkin',
      clips: ['g'],
      skinId: 'builtin:neon',
      ignoreBeatmapSkin: true,
    }).timeline;
    expect(layerOf(changed)).toEqual(before);
  });
});

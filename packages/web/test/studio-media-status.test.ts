import { builtinSceneChoices } from '@ord/core';
import {
  DEFAULT_BACKGROUNDS,
  DEFAULT_TIMELINE_RULES,
  applyEdit,
  elementClipsOf,
} from '@ord/core/edit';
import type { AudioClip, EditTimeline } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { clipFile, clipMedia } from '../src/studio/media/media-status.ts';
import type { MediaSource } from '../src/studio/media/media-status.ts';
import {
  replaceClipFile,
  replaceEverywhere,
  replaceSoundFile,
  replacementTypes,
  replacementTypesFor,
} from '../src/assets/replace-file.ts';
import { clipMenu } from '../src/studio/timeline/menus.ts';
import type { StudioProject } from '../src/project/project.ts';
import { cardClipsOf } from '@ord/core/edit';
import { editContext, newState, newTimeline, withElement } from './project-fixtures.ts';

const VIDEO = 'a'.repeat(64);
const NEW_VIDEO = 'b'.repeat(64);

/** A time line with a video clip showing `VIDEO`, looping or not. */
function withVideo(loop: boolean) {
  const added = withElement(newTimeline(), 'video', VIDEO);
  const set = applyEdit(
    added.timeline,
    { op: 'setLook', clips: [added.id], option: { key: 'loop', value: loop } },
    editContext(),
  );
  if (!set.ok) throw new Error(set.reason);
  const clip = elementClipsOf(set.timeline).find((c) => c.id === added.id)!;
  return { timeline: set.timeline, clip, id: added.id };
}

function media(has: boolean, lengths: [string, number][] = []): MediaSource {
  return { has: () => has, changed: () => false, name: () => 'cam.mp4', lengths: new Map(lengths) };
}

describe('the status of the file a clip plays', () => {
  it('is none for a clip that plays no file', () => {
    const { timeline } = withVideo(true);
    const gameplay = timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    expect(clipMedia(gameplay, media(true), 1)).toBeNull();
  });

  it('says a file the library lacks is offline, with its name', () => {
    const { clip } = withVideo(true);
    expect(clipMedia(clip, media(false), 1)).toMatchObject({
      sha256: VIDEO,
      name: 'cam.mp4',
      offline: true,
      spentFrom: null,
    });
  });

  it('tells where a clip that outlasts its file runs out, unless it loops', () => {
    const lengths: [string, number][] = [[VIDEO, 4000]];
    const looping = withVideo(true);
    expect(clipMedia(looping.clip, media(true, lengths), 1)?.spentFrom).toBeNull();
    const once = withVideo(false);
    if (once.clip.kind !== 'element') throw new Error('an element clip');
    // The clip is longer than 4 s, so the file runs out 4 s in (less its in-point).
    expect(once.clip.duration).toBeGreaterThan(4000);
    expect(clipMedia(once.clip, media(true, lengths), 1)?.spentFrom).toBe(4000);
    once.clip.media.inPoint = 1500;
    expect(clipMedia(once.clip, media(true, lengths), 1)?.spentFrom).toBe(2500);
    // A file as long as the clip never runs out; a length that is not known says nothing.
    expect(
      clipMedia(once.clip, media(true, [[VIDEO, once.clip.duration + 5000]]), 1)?.spentFrom,
    ).toBeNull();
    expect(clipMedia(once.clip, media(true), 1)?.spentFrom).toBeNull();
  });
});

describe('the file a clip plays', () => {
  it('is the clip’s own file, with the clip’s in-point', () => {
    const { clip } = withVideo(true);
    expect(clipFile(clip)).toMatchObject({ sha256: VIDEO, loop: true });
  });

  it('is none for a clip that plays none', () => {
    const { timeline } = withVideo(true);
    const gameplay = timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    expect(clipFile(gameplay)).toBeNull();
  });
});

describe('the clip menu’s Reveal in Media', () => {
  const host = (file: string | null) => {
    const revealed: string[] = [];
    return {
      revealed,
      host: {
        state: newState({
          timeline: newTimeline(),
          inOut: { in: null, out: null },
        } as StudioProject),
        split: () => {},
        rename: () => {},
        drawOrder: () => {},
        fileOf: () => file,
        revealMedia: (sha256: string) => void revealed.push(sha256),
        prepare: () => null,
        rulerMenu: () => [],
      },
    };
  };

  it('is there for a clip with a file, and shows that file', () => {
    const { host: h, revealed } = host(VIDEO);
    const clip = h.state.timeline.video.flatMap((t) => t.clips)[0]!;
    const reveal = clipMenu(h, clip.id).find((entry) => entry.name === 'reveal');
    expect(reveal?.label).toBe('Reveal in Media');
    reveal!.run({} as MouseEvent);
    expect(revealed).toEqual([VIDEO]);
  });

  it('is left out for a clip that plays no file', () => {
    const { host: h } = host(null);
    const clip = h.state.timeline.video.flatMap((t) => t.clips)[0]!;
    expect(clipMenu(h, clip.id).some((entry) => entry.name === 'reveal')).toBe(false);
  });
});

describe('replacing a file', () => {
  it('takes a file of the same kind', () => {
    expect(replacementTypes('gif')).toEqual(['png', 'jpeg', 'webp', 'gif']);
    expect(replacementTypes('mp4')).toEqual(['mp4', 'webm', 'mov', 'mkv']);
    expect(replacementTypes('flac')).toEqual(['mp3', 'ogg', 'wav', 'flac', 'm4a']);
  });

  it('changes only the file of the sound clip', () => {
    const sound: AudioClip = {
      id: 'sound-1',
      kind: 'media',
      start: 500,
      disabled: false,
      name: null,
      gainDb: 3,
      fadeInMs: 100,
      fadeOutMs: 200,
      volume: [],
      source: { kind: 'asset', asset: { sha256: VIDEO, type: 'wav', name: 'old.wav' } },
      inPoint: 250,
      duration: 3000,
      stream: 0,
      loop: true,
      speed: 1,
      keepPitch: true,
    };
    const timeline = newTimeline();
    const withSound: EditTimeline = {
      ...timeline,
      audio: [{ ...timeline.audio[0]!, clips: [sound] }, ...timeline.audio.slice(1)],
    };
    const next = replaceSoundFile(withSound, 'sound-1', {
      sha256: NEW_VIDEO,
      type: 'mp3',
      name: 'new.mp3',
    })!;
    const changed = next.audio[0]!.clips[0]!;
    expect(changed).toEqual({
      ...sound,
      source: { kind: 'asset', asset: { sha256: NEW_VIDEO, type: 'mp3', name: 'new.mp3' } },
    });
    expect(next.video).toBe(withSound.video);
    // A clip that is not there has no file to replace.
    expect(
      replaceSoundFile(withSound, 'nothing', { sha256: NEW_VIDEO, type: 'mp3', name: 'x' }),
    ).toBeNull();
  });
});

describe('replacing the file of a clip, or of all of them', () => {
  const OTHER = { sha256: NEW_VIDEO, type: 'webm', name: 'new.webm' } as const;
  const ORIGINAL = { sha256: VIDEO, type: 'mp4', name: 'cam.mp4' } as const;

  /** Two videos of one file, each with its linked sound, and a sound file of the same file on its own. */
  function twoVideos(): { timeline: EditTimeline; first: string; second: string } {
    const params = {
      rules: DEFAULT_TIMELINE_RULES,
      cards: builtinSceneChoices(),
      gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
    };
    let timeline = newTimeline();
    const ids: string[] = [];
    for (const at of [100_000, 200_000]) {
      const placed = applyEdit(
        timeline,
        {
          op: 'placeMedia',
          item: {
            kind: 'video',
            asset: ORIGINAL,
            inPoint: 0,
            duration: 5000,
            sounds: [{ stream: 0 }],
          },
          at,
          track: null,
          params,
        },
        editContext(),
      );
      if (!placed.ok) throw new Error(placed.reason);
      timeline = placed.timeline;
      ids.push(placed.select![0]!);
    }
    const alone = applyEdit(
      timeline,
      {
        op: 'placeMedia',
        item: {
          kind: 'sound',
          asset: ORIGINAL,
          inPoint: 0,
          duration: 2000,
          sounds: [{ stream: 0 }],
        },
        at: 300_000,
        track: null,
        params,
      },
      editContext(),
    );
    if (!alone.ok) throw new Error(alone.reason);
    return {
      timeline: alone.timeline,
      first: ids[0]!,
      second: ids[1]!,
    };
  }

  const filesOf = (timeline: EditTimeline) => ({
    videos: elementClipsOf(timeline)
      .filter((clip) => clip.type === 'video')
      .map((clip) => clip.options.file),
    sounds: timeline.audio.flatMap((track) =>
      track.clips.flatMap((clip) => (clip.kind === 'media' ? [clip.source.asset.sha256] : [])),
    ),
  });

  it('replaces only that clip and the sound linked to it that plays the same file', () => {
    const { timeline, first } = twoVideos();
    expect(filesOf(timeline)).toEqual({ videos: [VIDEO, VIDEO], sounds: [VIDEO, VIDEO, VIDEO] });
    const next = replaceClipFile(timeline, first, OTHER)!;
    const clips = elementClipsOf(next);
    expect(clips.find((clip) => clip.id === first)!.options.file).toBe(NEW_VIDEO);
    expect(clips.filter((clip) => clip.options.file === VIDEO)).toHaveLength(1);
    // One of the three sounds: the first video's. The other video's and the loose file keep theirs.
    expect(filesOf(next).sounds.filter((sha256) => sha256 === NEW_VIDEO)).toHaveLength(1);
    expect(filesOf(next).sounds.filter((sha256) => sha256 === VIDEO)).toHaveLength(2);
    // Times, links and the rest of the clip stay.
    expect(next.links).toEqual(timeline.links);
    expect(clips.find((clip) => clip.id === first)).toMatchObject({
      start: elementClipsOf(timeline).find((clip) => clip.id === first)!.start,
      duration: 5000,
    });
    // A clip with no file has nothing to replace.
    const play = timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    expect(replaceClipFile(timeline, play.id, OTHER)).toBeNull();
  });

  it('replaces the file in every clip and sound that uses it, and knows what kind may replace it', () => {
    const { timeline } = twoVideos();
    expect(replacementTypesFor(timeline, VIDEO)).toEqual(['mp4', 'webm', 'mov', 'mkv']);
    expect(replacementTypesFor(timeline, 'c'.repeat(64))).toBeNull();
    const next = replaceEverywhere(timeline, VIDEO, OTHER);
    expect(filesOf(next)).toEqual({
      videos: [NEW_VIDEO, NEW_VIDEO],
      sounds: [NEW_VIDEO, NEW_VIDEO, NEW_VIDEO],
    });
    // Nothing else changed: the clips' times and the links.
    expect(next.links).toEqual(timeline.links);
    expect(elementClipsOf(next).map((clip) => clip.start)).toEqual(
      elementClipsOf(timeline).map((clip) => clip.start),
    );
  });
});

describe('replacing a file that a card names', () => {
  const PICTURE = 'c'.repeat(64);
  const NEW_PICTURE = 'd'.repeat(64);

  it('replaces it in the options of the card clips too, and no other card', () => {
    const timeline = newTimeline();
    const [named, other] = cardClipsOf(timeline).filter((card) => card.scene === 'results');
    // A made-up style with a picture option is not needed: the options are replaced by value.
    const card = (id: string) => cardClipsOf(timeline).find((entry) => entry.id === id)!;
    const first = card(cardClipsOf(timeline)[0]!.id);
    first.options = { ...first.options, picture: PICTURE };
    expect(named).toBeDefined();
    expect(other).toBeUndefined();
    const next = replaceEverywhere(timeline, PICTURE, {
      sha256: NEW_PICTURE,
      type: 'png',
      name: 'new.png',
    });
    expect(cardClipsOf(next).map((entry) => entry.options.picture)).toEqual(
      cardClipsOf(timeline).map((entry) =>
        entry.id === first.id ? NEW_PICTURE : entry.options.picture,
      ),
    );
    // The time line given is as it was.
    expect(first.options.picture).toBe(PICTURE);
  });
});

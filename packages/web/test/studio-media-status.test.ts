import { addCustomElement, setOption } from '../src/project/layout-edit.ts';
import { defaultLayout } from '@ord/core';
import { reconcileElementClips } from '@ord/core/edit';
import { ALWAYS_SEEN } from '../../../test-support/always-seen.ts';
import type { AudioClip, EditTimeline } from '@ord/core/edit';
import { describe, expect, it } from 'vitest';
import { clipFile, clipMedia } from '../src/studio/media/media-status.ts';
import type { MediaSource } from '../src/studio/media/media-status.ts';
import {
  replaceEverywhere,
  replaceSoundFile,
  replacementTypes,
  replacementTypesFor,
} from '../src/assets/replace-file.ts';
import { elementNames } from '../src/studio/timeline/labels.ts';
import { clipMenu } from '../src/studio/timeline/menus.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

const VIDEO = 'a'.repeat(64);
const NEW_VIDEO = 'b'.repeat(64);

/** A layout with a video element showing `VIDEO`, and the time line with its clip. */
function withVideo(loop: boolean) {
  const base = defaultLayout();
  const added = addCustomElement(base, 'video')!;
  let layout = setOption(added.layout, added.id, 'file', VIDEO);
  layout = setOption(layout, added.id, 'loop', loop);
  const timeline = reconcileElementClips(newTimeline(base, FACTS), layout, base, ALWAYS_SEEN);
  const clip = timeline.video
    .flatMap((track) => track.clips)
    .find((c) => c.kind === 'element' && c.elementId === added.id)!;
  return { layout, timeline, clip, id: added.id };
}

function media(has: boolean, lengths: [string, number][] = []): MediaSource {
  return { has: () => has, changed: () => false, name: () => 'cam.mp4', lengths: new Map(lengths) };
}

describe('the status of the file a clip plays', () => {
  it('is none for a clip that plays no file', () => {
    const { layout, timeline } = withVideo(true);
    const gameplay = timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    expect(clipMedia(gameplay, elementNames(layout), media(true), 1)).toBeNull();
  });

  it('says a file the library lacks is offline, with its name', () => {
    const { layout, clip } = withVideo(true);
    expect(clipMedia(clip, elementNames(layout), media(false), 1)).toMatchObject({
      sha256: VIDEO,
      name: 'cam.mp4',
      offline: true,
      spentFrom: null,
    });
  });

  it('tells where a clip that outlasts its file runs out, unless it loops', () => {
    const lengths: [string, number][] = [[VIDEO, 4000]];
    const looping = withVideo(true);
    expect(
      clipMedia(looping.clip, elementNames(looping.layout), media(true, lengths), 1)?.spentFrom,
    ).toBeNull();
    const once = withVideo(false);
    const names = elementNames(once.layout);
    if (once.clip.kind !== 'element') throw new Error('an element clip');
    // The clip is longer than 4 s, so the file runs out 4 s in (less its in-point).
    expect(once.clip.duration).toBeGreaterThan(4000);
    expect(clipMedia(once.clip, names, media(true, lengths), 1)?.spentFrom).toBe(4000);
    once.clip.media.inPoint = 1500;
    expect(clipMedia(once.clip, names, media(true, lengths), 1)?.spentFrom).toBe(2500);
    // A file as long as the clip never runs out; a length that is not known says nothing.
    expect(
      clipMedia(once.clip, names, media(true, [[VIDEO, once.clip.duration + 5000]]), 1)?.spentFrom,
    ).toBeNull();
    expect(clipMedia(once.clip, names, media(true), 1)?.spentFrom).toBeNull();
  });
});

describe('the file a clip plays', () => {
  it('is the element’s file, with the clip’s in-point', () => {
    const { layout, clip } = withVideo(true);
    expect(clipFile(clip, elementNames(layout))).toMatchObject({ sha256: VIDEO, loop: true });
  });

  it('is none for a clip that plays none', () => {
    const { layout, timeline } = withVideo(true);
    const gameplay = timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    expect(clipFile(gameplay, elementNames(layout))).toBeNull();
  });
});

describe('the clip menu’s Reveal in Media', () => {
  const host = (file: string | null) => {
    const revealed: string[] = [];
    return {
      revealed,
      host: {
        state: newState({
          layout: defaultLayout(),
          timeline: newTimeline(),
          inOut: { in: null, out: null },
        } as StudioProject),
        split: () => {},
        rename: () => {},
        drawOrder: () => {},
        fileOf: () => file,
        revealMedia: (sha256: string) => void revealed.push(sha256),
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

describe('replacing a missing file everywhere it is used', () => {
  it('changes the element and the sound clips that use it, and knows what kind may replace it', () => {
    const { layout, timeline, id } = withVideo(true);
    expect(replacementTypesFor(layout, timeline, VIDEO)).toEqual(['mp4', 'webm', 'mov', 'mkv']);
    expect(replacementTypesFor(layout, timeline, NEW_VIDEO)).toBeNull();
    const next = replaceEverywhere(layout, timeline, VIDEO, {
      sha256: NEW_VIDEO,
      type: 'webm',
      name: 'new.webm',
    });
    expect(next.layout.elements.find((element) => element.id === id)!.options.file).toBe(NEW_VIDEO);
    // Nothing else of the layout or the time line changed.
    expect(next.timeline.video).toEqual(timeline.video);
    expect(next.layout.elements.filter((element) => element.options.file === VIDEO)).toEqual([]);
  });
});

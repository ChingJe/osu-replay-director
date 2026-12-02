/**
 * Which profile pictures an export job keeps (`drawnAvatars`): those the elements of its video
 * draw, whatever the style (the application's own or an installed pack), and none that no
 * element draws. Every name and number is made up.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, DEFAULT_MODS_FILTER, effectiveModsFilter } from '@ord/core';
import type { AvatarRef, ExportOnline } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, ElementClip } from '@ord/core/edit';
import { SAMPLE_USER, sampleScore } from '../../../test-support/scene-data.ts';
import { drawnAvatars } from '../src/export/job-online.ts';
import type { PackSource } from '../src/render/pack/pack-resources.ts';
import { newTimeline } from './project-fixtures.ts';

const PLAYER = { ...SAMPLE_USER, userId: 4242 };
const RIVAL = sampleScore(700, { userId: 77, username: 'Fake Rival', beatmapId: 9001 });
const ONLINE: Pick<ExportOnline, 'boards' | 'player' | 'avatars'> = {
  boards: [
    {
      filter: JSON.stringify(effectiveModsFilter(DEFAULT_MODS_FILTER)),
      order: null,
      scores: [RIVAL],
      incomplete: false,
      limits: [],
    },
  ],
  player: PLAYER,
  avatars: [
    { userId: 4242, sha256: 'a'.repeat(64) },
    { userId: 77, sha256: 'b'.repeat(64) },
  ],
};
const PLAYERS_ONLY: AvatarRef[] = [ONLINE.avatars[0]!];

/** A time line of one element of `type` in the style `styleId` with `options`: no scenes. */
function only(
  type: ElementClip['type'],
  styleId: string,
  options: Record<string, unknown> = {},
): EditTimeline {
  const timeline = structuredClone(newTimeline());
  const source = elementClipsOf(timeline)[0]!;
  const clip: ElementClip = {
    ...source,
    type,
    styleId,
    options: options as ElementClip['options'],
  };
  return {
    ...timeline,
    video: [{ ...timeline.video[0]!, clips: [clip] }],
  };
}

describe('the pictures a job keeps', () => {
  it('has every player’s for each leaderboard style that draws them', () => {
    for (const style of ['avatar', 'arc', 'block']) {
      const key = style === 'avatar' ? 'avatar' : 'avatars';
      const timeline = only('leaderboard', `builtin:leaderboard.${style}`, { [key]: true });
      expect(drawnAvatars(ONLINE, timeline), style).toEqual(ONLINE.avatars);
      const off = only('leaderboard', `builtin:leaderboard.${style}`, { [key]: false });
      expect(drawnAvatars(ONLINE, off), `${style} off`).toEqual([]);
    }
  });

  it('has none for a leaderboard style that draws no pictures', () => {
    for (const style of ['classic', 'compact', 'card', 'hairline', 'arcade']) {
      const timeline = only('leaderboard', `builtin:leaderboard.${style}`);
      expect(drawnAvatars(ONLINE, timeline), style).toEqual([]);
    }
  });

  it('has the player’s for each other element that draws it, unless its picture is off', () => {
    const cases: [ElementClip['type'], string, string][] = [
      ['playerInfo', 'classic', ''],
      ['mapInfo', 'broadcast', ''],
      ['health', 'avatar', 'avatar'],
      ['playerInfo', 'arc', 'avatar'],
      ['playerInfo', 'block', 'avatar'],
      ['playerInfo', 'hairline', 'avatar'],
      ['playerInfo', 'arcade', 'avatar'],
    ];
    for (const [type, style, key] of cases) {
      const id = `builtin:${type}.${style}`;
      const on = key === '' ? {} : { [key]: true };
      expect(drawnAvatars(ONLINE, only(type, id, on)), id).toEqual(PLAYERS_ONLY);
      if (key !== '')
        expect(drawnAvatars(ONLINE, only(type, id, { [key]: false })), id).toEqual([]);
    }
  });

  it('follows an installed pack by what the pack reads', () => {
    const arc = BUILTIN_PACKS.find((pack) => pack.manifest.id === 'builtin:leaderboard.arc')!;
    const classic = BUILTIN_PACKS.find(
      (pack) => pack.manifest.id === 'builtin:leaderboard.classic',
    )!;
    const packs = new Map<string, PackSource>([
      ['acme:leaderboard.pictures', { sha256: 'c'.repeat(64), manifest: arc.manifest }],
      ['acme:leaderboard.plain', { sha256: 'd'.repeat(64), manifest: classic.manifest }],
    ]);
    const packOf = (id: string) => packs.get(id);
    expect(drawnAvatars(ONLINE, only('leaderboard', 'acme:leaderboard.pictures'), packOf)).toEqual(
      ONLINE.avatars,
    );
    expect(drawnAvatars(ONLINE, only('leaderboard', 'acme:leaderboard.plain'), packOf)).toEqual([]);
    // A style that is no pack's (a skin's, one not installed any more) draws no picture.
    expect(drawnAvatars(ONLINE, only('leaderboard', 'acme:leaderboard.gone'), packOf)).toEqual([]);
  });

  it('has none of an element that is not drawn', () => {
    const timeline = only('leaderboard', 'builtin:leaderboard.arc', { avatars: true });
    elementClipsOf(timeline)[0]!.disabled = true;
    expect(drawnAvatars(ONLINE, timeline)).toEqual([]);
  });
});

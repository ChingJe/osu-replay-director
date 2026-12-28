import { addedRowAtPlayEnd, playEndPlace, replayGradeOf } from '@ord/core';
import { clipPlaces, playOf } from '@ord/core/edit';
import type { PlayNumber } from '@ord/core/edit';
import { playerLabel, shownMods } from '../../library/replay-model.ts';
import type { PlayParts } from '../../playback/playback-setup.ts';
import type { PlaybackSession } from '../../playback/session.ts';
import { avatarOf, pictureUrl } from '../../render/media/pictures.ts';
import { playerOfPlay } from '../../render/pack/leaderboard-items.ts';
import { drawnMods } from '../../render/pack/mod-items.ts';
import type { StudioConfig } from '../control/config.ts';
import type { InspectorConfig } from './inspector.ts';

interface ShownPlay {
  readonly parts: PlayParts;
  readonly session: Pick<PlaybackSession, 'widgetFeed' | 'record' | 'result'> | null;
}

/** Who played, and the mods the play shows; Auto has no replay. */
function nameOf({ replay, rules }: PlayParts): string {
  const player = replay === null ? 'Auto' : playerLabel(replay);
  return `${player} · ${shownMods(rules.mods).join('')}`;
}

/** What the inspector shows of a play: of the selected clip's, or the first with no clip. */
export function playDataOfSelection(
  config: Pick<StudioConfig, 'state' | 'controller' | 'others' | 'parts'>,
): Pick<
  InspectorConfig,
  | 'rowPictures'
  | 'boardRows'
  | 'boardOrder'
  | 'playEndPlace'
  | 'newRow'
  | 'boardsVersion'
  | 'replayMods'
  | 'drawnMods'
  | 'playNames'
> {
  const played = (play: PlayNumber): ShownPlay =>
    config.others.find((other) => other.play === play) ?? {
      parts: config.parts(),
      session: config.controller.current?.session ?? null,
    };
  const shown = (): ShownPlay => {
    const { state } = config;
    const clip = state.clip === null ? undefined : clipPlaces(state.timeline).get(state.clip)?.clip;
    return played(clip === undefined ? 1 : playOf(clip));
  };
  const feed = () => shown().session?.widgetFeed ?? null;
  return {
    rowPictures: () => {
      const sources = feed()?.sources ?? null;
      return {
        key: sources?.avatars ?? null,
        play: playerOfPlay(sources),
        avatarUrl: (userId) => {
          const sha256 = avatarOf(sources, userId);
          return sha256 === null ? null : pictureUrl(sha256);
        },
      };
    },
    boardRows: (query, play) => played(play).session?.widgetFeed?.rowsOf(query) ?? null,
    boardOrder: (query, play) => played(play).session?.widgetFeed?.orderOf(query) ?? null,
    playEndPlace: (query, play) => {
      const { session } = played(play);
      const sources = session?.widgetFeed?.sources ?? null;
      return session === null || sources === null
        ? null
        : playEndPlace(sources, session.record, query);
    },
    newRow: (play) => {
      const { session } = played(play);
      const sources = session?.widgetFeed?.sources ?? null;
      if (session === null || sources === null) return null;
      // The values of the end of the play, wherever the playhead is.
      return (id) =>
        addedRowAtPlayEnd(id, sources, session.record, replayGradeOf(session.result.grade));
    },
    // Of every play: the leaderboards selected may be of both.
    boardsVersion: () =>
      [config.controller.current?.session, ...config.others.map(({ session }) => session)].reduce(
        (sum, session) => sum + (session?.widgetFeed?.boardsVersion ?? 0),
        0,
      ),
    replayMods: () => shown().parts.rules.mods.map((mod) => mod.acronym),
    playNames: () =>
      [{ play: 1 as const, parts: config.parts() }, ...config.others].map(({ play, parts }) => ({
        play,
        name: nameOf(parts),
      })),
    drawnMods: () => {
      const { mods, client } = shown().parts.rules;
      return drawnMods(mods, client);
    },
  };
}

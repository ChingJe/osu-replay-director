/** Loading the information widgets' sources of a playback into its `WidgetFeed`. */

import { clockRate, NO_CARD_PLACES, isMd5Hex } from '@ord/core';
import type { CardPlaceJudge, GameEvent, WidgetSources } from '@ord/core';
import { call } from '../ipc.ts';
import { skinNames } from '../library/skin-name.ts';
import { BoardPool } from './board-pool.ts';
import { watchLibraryReplays } from './library-replays.ts';
import type { PlayTarget } from './load.ts';
import { askOnlineParts, askThrough } from './online-play.ts';
import { PlayWebsite } from './play-website.ts';
import { everyBoard } from './project-boards.ts';
import type { ProjectBoards } from './project-boards.ts';
import { loadPlayValues, widgetSources } from './widget-load.ts';
import type { WidgetPlayInput } from './widget-load.ts';
import { sameBoards } from './widget-sources.ts';
import type { BoardsFor, OwnPlay, WidgetFeed, WidgetPlay } from './widget-sources.ts';

/** `judge`, which gives undefined where it fails: what cannot be judged is asked for. */
export function orUnjudged(
  judge: NonNullable<OwnPlay['judgeCards']>,
): NonNullable<OwnPlay['judgeCards']> {
  return (told) => {
    try {
      return judge(told);
    } catch (error) {
      console.error('The cards cannot be judged:', error);
      return undefined;
    }
  };
}

/**
 * Loads the information widgets' sources of the player's play (`events`: one run of the whole
 * play) into `feed`, in the background: the widgets show nothing until the pp and the website's
 * answers are there, then what could be loaded, and the players' pictures once downloaded. A
 * difficulty the library does not list (no MD5) gets no pp and no online data.
 */
export function feedWidgets(
  feed: WidgetFeed,
  events: readonly GameEvent[],
  play: WidgetPlay,
): void {
  if (!window.ord) {
    feed.settle();
    return;
  }
  const ask = askThrough(window.ord);
  // The boards that list the library's replays read them again when the library's change.
  watchLibraryReplays(window.ord);
  const { data, rules, replay } = play;
  void (async () => {
    // The library's listing is asked for once for the playback: the scenes take the MD5 from here.
    const lookup = replay?.beatmapMd5 == null ? difficultyMd5(play.target) : null;
    if (lookup !== null) feed.lookedUp(play.target, lookup);
    const [md5, names] = await Promise.all([replay?.beatmapMd5 ?? lookup, skinNames()]);
    const asked = {
      md5: md5 ?? '',
      playerName: replay === null ? 'Auto' : (replay.playerName ?? ''),
    };
    const input: WidgetPlayInput = {
      bridge: window.ord!,
      beatmapKey: { setId: play.target.setId, md5: asked.md5 },
      parsed: data.parsed,
      beatmap: data.beatmap,
      client: rules.client,
      mods: rules.mods,
      clockRate: clockRate(rules.mods),
      introStart: play.startTime,
      events,
      playerName: asked.playerName,
      playedAt: play.playedAt,
      utcOffset: null,
      skinName: names.get(play.target.skinId) ?? '',
      skinNames: names,
    };
    const local = isMd5Hex(md5) ? { md5, playedId: play.replayId ?? null, ask } : null;
    const judgeCards = play.cardPlaces === undefined ? undefined : orUnjudged(play.cardPlaces);
    const website = new PlayWebsite(window.ord!);
    if (play.kept !== undefined) website.keeping(play.kept);
    feed.askOf(website);
    const values = loadPlayValues(input);
    values.then(
      (known) => feed.hasOwn({ asked, input, values: known, local, judgeCards }),
      // Its failure is thrown where the sources are made of it.
      () => feed.hasOwn(null),
    );
    const [parts] = await Promise.all([askOnlineParts(website, asked), website.learnState()]);
    const pool = new BoardPool(
      parts.beatmap,
      rules.mods.map((mod) => mod.acronym),
      rules.client,
      website,
      local,
    );
    const made = async () => widgetSources({ ...input, online: parts, boards: pool }, await values);
    // The boards of the clips that need one whatever the cards draw; the cards add more only when
    // there is something to judge them by.
    const boardsFor: BoardsFor =
      typeof play.boards === 'function' ? play.boards : () => play.boards as ProjectBoards;
    const all = boardsFor();
    const fixed = boardsFor(NO_CARD_PLACES);
    let sources: WidgetSources;
    let queries = all;
    let cardPlaces: CardPlaceJudge | undefined;
    if (judgeCards === undefined || sameBoards(all, fixed)) {
      // The boards the layout asks for are in before the widgets show.
      await pool.ensure(everyBoard(all));
      sources = await made();
    } else {
      // A card that draws no place has no use for its board: the boards the other clips need are
      // asked for while the play's data is made, and the cards' only when they draw their place.
      [, sources] = await Promise.all([pool.ensure(everyBoard(fixed)), made()]);
      cardPlaces = judgeCards({ sources, online: parts });
      if (cardPlaces !== undefined) queries = boardsFor(cardPlaces);
      // The boards the layout asks for are in before the widgets show.
      await pool.ensure(everyBoard(queries));
    }
    feed.show(sources, parts, ask, {
      pool,
      asked,
      input,
      queries: everyBoard(queries),
      matched: queries.clips,
      wanted: play.boards,
      judgeCards,
      cardPlaces,
    });
    // The pictures after: the widgets draw the players' initials until then.
    await feed.loadPictures();
  })()
    .catch((error: unknown) => {
      console.error('The widgets cannot be loaded:', error);
    })
    .finally(() => feed.settle());
}

/** The MD5 of the difficulty `target` plays, from the library; null when it is not listed. */
export async function difficultyMd5(target: PlayTarget): Promise<string | null> {
  try {
    const sets = await call('library.listBeatmapSets', {});
    const set = sets.find((candidate) => candidate.id === target.setId);
    const name = target.filename.toLowerCase();
    return set?.difficulties.find((d) => d.filename.toLowerCase() === name)?.md5 ?? null;
  } catch {
    return null;
  }
}

import type { ThumbnailDesign } from '@ord/core';
import type { StudioState } from '../project/studio-state.ts';
import { libraryFileChooser } from '../ui/asset-chooser.ts';
import type { ToastKind } from '../messages.ts';
import type { WebsiteLineOf } from '../ui/website-line.ts';
import { fillPlayerIn } from '../project/player-fill.ts';
import { keptPlayerOf } from '../playback/kept-website.ts';
import type { SectionNeeds } from '../project/website-hint.ts';
import { boardNeeds } from '../project/website-needs.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { boardQueryOf } from '@ord/core';
import type { DataPanelConfig } from './data-panel.ts';
import type { ThumbnailScene } from './render.ts';
import { thumbnailBoardInput, thumbnailCountryRows } from './style-input.ts';
import type { StyleInputHost, ThumbnailStyleRows } from './style-input.ts';
import type { ThumbnailSources } from './thumbnail-sources.ts';
import { thumbnailPlayerNeeds } from './website-places.ts';

export interface DataTabParts {
  readonly state: StudioState;
  readonly sources: ThumbnailSources;
  scene(): ThumbnailScene;
  styleHost(): StyleInputHost;
  readonly styleRows: ThumbnailStyleRows;
  readonly websiteLine: WebsiteLineOf;
  toast(message: string, kind?: ToastKind): void;
}

/** What the Data tab's fields draw of the website; the place is among no board once it is typed. */
function websiteNeeds(design: Readonly<ThumbnailDesign>): SectionNeeds[] {
  const { styleId, options } = design;
  const query = boardQueryOf(currentStyles(), { type: 'thumbnail', styleId, options });
  const boards = design.fields.rank?.kind === 'manual' ? [] : [query];
  return [
    { section: 'board', needs: boardNeeds(boards) },
    { section: 'player', needs: thumbnailPlayerNeeds(design) },
  ];
}

export function dataTabConfig(parts: DataTabParts): DataPanelConfig {
  const { state, sources } = parts;
  const commit = (design: ThumbnailDesign, label: string): void => {
    state.commit({ thumbnail: design }, label);
  };
  return {
    sourceLabel: () => sources.data?.label ?? null,
    // As drawn: the status follows the values typed in.
    values: () => (sources.data === null ? null : parts.scene().data.values),
    fields: () => state.project.thumbnail.fields,
    setField: (token, source) => {
      const fields = { ...state.committed.thumbnail.fields };
      if (source === undefined) delete fields[token];
      else fields[token] = source;
      commit({ ...state.committed.thumbnail, fields }, `{${token}}`);
    },
    player: () => state.project.thumbnail.player,
    setPlayer: (player, label) => {
      const next = { ...state.committed.thumbnail };
      if (player === undefined) delete next.player;
      else next.player = player;
      commit(next, label);
    },
    sourceValues: () => sources.data?.facts.values ?? null,
    countryRows: (off) => thumbnailCountryRows(parts.styleHost(), off),
    files: libraryFileChooser(parts.toast, state),
    toast: (message) => parts.toast(message, 'error'),
    websiteLine: () => parts.websiteLine('thumbnail', () => websiteNeeds(state.project.thumbnail)),
    boardRows: () => parts.styleRows.board(thumbnailBoardInput(parts.styleHost())),
    keptPlayer: () => keptPlayerOf(state.committed.website, 1),
    fillPlayer: (player) =>
      void fillPlayerIn({
        state,
        play: 1,
        userId: player.userId,
        target: { kind: 'thumbnail' },
        toast: parts.toast,
      }),
  };
}

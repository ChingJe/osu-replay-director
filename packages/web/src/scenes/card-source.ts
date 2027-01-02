import { boardQueryOf, sceneDataForCard, sceneDataForSecond } from '@ord/core';
import type {
  BoardQuery,
  CardChanges,
  FrameShape,
  PictureRef,
  SceneChoice,
  SceneData,
  SceneKind,
} from '@ord/core';
import { currentStyles } from '../render/pack/installed-packs.ts';
import { createSceneView } from './create-scene-view.ts';
import { withOwnCovers } from './own-covers.ts';
import type { SceneView } from './scene-view.ts';

/** What the cards of a video are drawn from: the scene data of its play, and of a second one. */
export interface CardSource {
  /** Ranked on the default board. */
  readonly data: SceneData;
  /** Ranked on the board `query` names: each card's own. */
  readonly dataFor: (query: Readonly<BoardQuery>) => SceneData;
  /** Where the player's avatar is (`ord://picture/…`); null without one. */
  readonly avatarUrl: string | null;
  /** The second play's, in a video of two. */
  readonly second?: Omit<CardSource, 'second'>;
}

/** The scene data of each play `source` has; none without one. */
export function sceneDataByPlay(source: CardSource | null): readonly SceneData[] {
  if (source === null) return [];
  return [source.data, ...(source.second === undefined ? [] : [source.second.data])];
}

/** A card as far as its view depends on it. */
export interface CardToDraw {
  readonly kind: SceneKind;
  readonly choice: Readonly<SceneChoice>;
  /** What it changed of what the data says. */
  readonly own: Readonly<CardChanges>;
  /** The shape of the video it is drawn in. */
  readonly shape: FrameShape;
}

/** The view of a card, showing its place on its own board and what it changed of the data. */
export async function viewOfCard(
  source: CardSource,
  { kind, choice, own, shape }: CardToDraw,
  {
    covers,
    siteKey,
  }: {
    /** Downloads the covers the card's own best scores lack; absent: they are in the data. */
    readonly covers?: (urls: readonly string[]) => Promise<PictureRef[]>;
    readonly siteKey?: string;
  } = {},
): Promise<SceneView> {
  const query = boardQueryOf(currentStyles(), { type: kind, ...choice, shape });
  const data = sceneDataForCard(source.dataFor(query), own);
  const { second } = source;
  return createSceneView(
    choice,
    shape,
    {
      data: covers === undefined ? data : await withOwnCovers(data, covers),
      avatar: source.avatarUrl,
      ...(second === undefined
        ? {}
        : {
            second: {
              data: sceneDataForSecond(second.dataFor(query), own),
              avatar: second.avatarUrl,
            },
          }),
    },
    siteKey,
  );
}

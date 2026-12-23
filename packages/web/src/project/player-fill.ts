/**
 * Filling in a player looked up before: their kept pictures are copied into the library, then
 * their values are written to the clips or the thumbnail as a copy, in one step.
 */

import {
  assetKeysIn,
  filledPlayer,
  filledThumbnail,
  foundPlayerWithin,
  MAX_ASSETS,
} from '@ord/core';
import type {
  AssetInfo,
  AssetRef,
  FoundPlayer,
  OsuPlayerCopy,
  OsuUser,
  PlayerCopyPicture,
  PlayerField,
} from '@ord/core';
import { applyEdit, elementClipsOf } from '@ord/core/edit';
import { rememberAsset } from '../assets/asset-catalogue.ts';
import { call } from '../ipc.ts';
import { describeError } from '../messages.ts';
import type { ToastKind } from '../messages.ts';
import { LaterEdit, mayApply } from './later-edit.ts';
import type { StudioProject } from './project.ts';
import type { StudioState } from './studio-state.ts';

export type FillTarget =
  /** The clips chosen, and the player fields their styles show between them. */
  | {
      readonly kind: 'clips';
      readonly clips: readonly string[];
      readonly fields: readonly PlayerField[];
    }
  | { readonly kind: 'thumbnail' };

export interface PlayerFill {
  readonly state: StudioState;
  readonly userId: number;
  readonly target: FillTarget;
  /** The website's profile of the replay's own player, whose badges and months must not stay. */
  readonly data: Readonly<OsuUser> | null;
  toast(message: string, kind?: ToastKind): void;
}

/** The projects a fill is under way in: a second press waits for the first to end. */
const filling = new WeakSet<StudioState>();

function picturesFor(target: FillTarget): PlayerCopyPicture[] {
  if (target.kind === 'thumbnail') return ['avatar'];
  const shown = new Set<PlayerField>(target.fields);
  return (['avatar', 'cover', 'badges'] as const).filter((field) => shown.has(field));
}

const refOf = ({ sha256, type, name }: AssetInfo): AssetRef => ({ sha256, type, name });

function foundIn(copy: Readonly<OsuPlayerCopy>): FoundPlayer {
  return {
    user: copy.user,
    avatar: copy.avatar === null ? null : refOf(copy.avatar),
    cover: copy.cover === null ? null : refOf(copy.cover),
    badges: copy.badges.map(({ picture, description }) => ({
      picture: refOf(picture),
      description,
    })),
  };
}

/** The clips of `clips` that are still on the time line. */
function stillThere(state: StudioState, clips: readonly string[]): string[] {
  const timeline = state.committed.timeline;
  const ids = new Set([
    ...elementClipsOf(timeline).map((clip) => clip.id),
    ...timeline.video.flatMap((track) =>
      track.clips.flatMap((clip) => (clip.kind === 'scene' ? [clip.id] : [])),
    ),
  ]);
  return clips.filter((id) => ids.has(id));
}

/**
 * The project as `found` would leave it, to count the files it names. Null when the clips take
 * nothing (the edit itself then says why).
 */
function filled(
  state: StudioState,
  target: FillTarget,
  found: Readonly<FoundPlayer>,
  data: Readonly<OsuUser> | null,
): StudioProject | null {
  const project = state.committed;
  const player = filledPlayer(found, data);
  if (target.kind === 'thumbnail') {
    return { ...project, thumbnail: filledThumbnail(project.thumbnail, player) };
  }
  const clips = [...target.clips];
  const result = applyEdit(
    project.timeline,
    { op: 'fillPlayer', clips, player },
    state.editContext(),
  );
  return result.ok ? { ...project, timeline: result.timeline } : null;
}

function write(
  state: StudioState,
  target: FillTarget,
  found: Readonly<FoundPlayer>,
  data: Readonly<OsuUser> | null,
): boolean {
  const player = filledPlayer(found, data);
  const outcome =
    target.kind === 'thumbnail'
      ? state.commit(
          { thumbnail: filledThumbnail(state.committed.thumbnail, player) },
          `Fill in ${found.user.username}`,
        )
      : state.edit({ op: 'fillPlayer', clips: [...target.clips], player });
  return outcome.ok;
}

/** What was left out, one line for each reason. */
function sayLeftOut(refused: number, full: number, toast: PlayerFill['toast']): void {
  if (refused > 0) {
    const what = refused === 1 ? 'a GIF picture' : `${refused} GIF pictures`;
    toast(`Left out ${what}: a clip takes PNG, JPEG or WebP.`, 'warning');
  }
  if (full > 0) {
    const what = full === 1 ? '1 picture' : `${full} pictures`;
    toast(`Left out ${what}: a project takes at most ${MAX_ASSETS} files.`, 'warning');
  }
}

async function copyAndWrite({ state, userId, target, data, toast }: PlayerFill): Promise<void> {
  const work = new LaterEdit(state);
  const pictures = picturesFor(target);
  const copy = await call('osuApi.copyPlayer', { userId, pictures });
  for (const asset of [copy.avatar, copy.cover, ...copy.badges.map((badge) => badge.picture)]) {
    if (asset !== null) rememberAsset(asset);
  }
  const { username } = copy.user;
  if (!(await mayApply(work, username, toast))) return;
  let to = target;
  if (target.kind === 'clips') {
    const clips = stillThere(state, target.clips);
    if (clips.length === 0) return;
    to = { ...target, clips };
  }
  const found = foundIn(copy);
  // The files the project names apart from the pictures this fill writes.
  const without = filled(state, to, { ...found, avatar: null, cover: null, badges: [] }, data);
  const used = new Set(without === null ? [] : assetKeysIn(JSON.stringify(without)));
  const within = foundPlayerWithin(found, used);
  if (!write(state, to, within.found, data)) return;
  toast(`Filled in ${username}. Undo takes it back in one step.`);
  sayLeftOut(copy.refused, within.left, toast);
}

/** Fills the player in; does nothing while a fill of the same project is under way. */
export async function fillPlayerIn(fill: PlayerFill): Promise<void> {
  if (filling.has(fill.state)) return;
  filling.add(fill.state);
  try {
    await copyAndWrite(fill);
  } catch (error) {
    if (!fill.state.closed) fill.toast(describeError(error), 'error');
  } finally {
    filling.delete(fill.state);
  }
}

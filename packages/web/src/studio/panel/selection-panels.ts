/**
 * The property panel for the selections that are no single clip, group or nothing: several clips
 * ("N items", with Disable all, Delete all, Link and Unlink), tracks (a track's name, flags, volume), and a stretch of empty time on a track.
 */

import { clipPlaces, linkOf, primaryPlayfieldLook, shapeOf } from '@ord/core/edit';
import { acrossSkinOf } from '../../project/skin-selection.ts';
import type {
  AudioTrack,
  FailClip,
  GameplayAudioClip,
  PlayfieldClip,
  VideoTrack,
} from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { el } from '../../dom.ts';
import { createSwitch } from '../../ui/switch.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import { clipName } from '../timeline/labels.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import { groupSelection } from '../timeline/actions.ts';
import { trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { clipHints } from './clip-hints.ts';
import { styleRows } from './element-rows.ts';
import { stemRows } from './stem-rows.ts';
import { gameSoundSkinRow, hitsoundsRow, selectionSkinRows, skinRows } from './skin-rows.ts';
import { pictureRows } from './picture-rows.ts';
import { transformHeading } from './transform-rows.ts';
import { cardStyleRows } from './scene-inspector.ts';
import { clipRowRows } from './board-rows.ts';
import { clipBeatmapRows } from './beatmap-data.ts';
import { clipPlayerRows } from './player-data.ts';
import { clipTopPlayRows } from './top-plays-list.ts';
import { themeSectionOf } from './look-edits.ts';
import { sourceRows } from './clip-replay.ts';
import { playerRow } from './play-rows.ts';
import { cardBehindRows } from './card-behind-rows.ts';
import { hiddenModsRows } from './hidden-mods-rows.ts';
import { modIconRows } from './mod-icon-rows.ts';
import { actions, button, head, infoRow, namedInfoRow, section, withTip } from './parts.ts';

/** Several clips selected (Ctrl+click): who they are, and what can be done to all of them. */
export function multiPanel(ctx: PanelContext, clips: readonly string[]): HTMLElement[] {
  const { state } = ctx;
  const places = clipPlaces(state.timeline);
  const found = clips.flatMap((id) => {
    const place = places.get(id);
    return place === undefined ? [] : [place];
  });
  const rows: HTMLElement[] = [
    head('Selection', `${found.length} items`),
    ...clipHints(
      ctx,
      found.map((place) => place.clip),
    ),
  ];
  const selected = found.map((place) => place.clip);
  rows.push(...playerRow(ctx, selected), ...sourceRows(ctx, selected));
  // A selection of background and storyboard clips shares their rows. A storyboard's sounds, which
  // its pictures bring into a selection through their link, do not count against it.
  const dimmable = found.flatMap((place) =>
    place.clip.kind === 'background' || place.clip.kind === 'storyboard' ? [place.clip] : [],
  );
  const sounds = found.filter((place) => place.clip.kind === 'storyboardAudio').length;
  if (dimmable.length > 0 && dimmable.length + sounds === found.length) {
    rows.push(...pictureRows(ctx, dimmable));
  }
  // Element clips of one type: their style and options are changed together (one step).
  const elements = found.flatMap((place) => (place.clip.kind === 'element' ? [place.clip] : []));
  let styled = false;
  if (elements.length === found.length && elements.every((c) => c.type === elements[0]!.type)) {
    rows.push(...styleRows(ctx, elements, true));
    styled = true;
  }
  // Cards of one kind: their style and options are changed together too. Cards of different kinds,
  // or cards with other clips, have no style in common.
  const cards = found.flatMap((place) => (place.clip.kind === 'scene' ? [place.clip] : []));
  rows.push(...cardBehindRows(state, cards));
  if (cards.length === found.length && cards.every((c) => c.scene === cards[0]!.scene)) {
    rows.push(...cardStyleRows(ctx, cards));
    styled = true;
  }
  // The rows of the leaderboards among them: listed together, and a change reaches the ones that list the row.
  rows.push(
    ...clipRowRows(
      ctx,
      found.flatMap((place) => (place.clip.kind === 'element' ? [place.clip] : [])),
    ),
  );
  // The best scores of the results cards among them: listed together, and a change reaches the ones that list the score.
  rows.push(
    ...clipTopPlayRows(
      ctx,
      found.map((place) => place.clip),
    ),
  );
  // The Theme section of the clips' own themes is written to each of them, whatever they are (a
  // style section has the section when the clips share one).
  const themed = found.flatMap((place) =>
    place.clip.kind === 'element' || place.clip.kind === 'scene' ? [place.clip] : [],
  );
  if (!styled && themed.length > 0) rows.push(themeSectionOf(state, themed, ctx.styleFolds));
  // The skin of the mod icons: written to each selected clip that draws them, whatever they are
  // (a style section has the row when the clips share one).
  if (!styled)
    rows.push(
      ...modIconRows(
        state,
        found.map((place) => place.clip),
      ),
      ...hiddenModsRows(
        state,
        found.map((place) => place.clip),
      ),
    );
  rows.push(...clipBeatmapRows(ctx, cards));
  // The player values: every selected element and card whose style shows the player, whatever
  // their types, is edited together.
  rows.push(
    ...clipPlayerRows(
      ctx,
      found.flatMap((place) =>
        place.clip.kind === 'element' || place.clip.kind === 'scene' ? [place.clip] : [],
      ),
    ),
  );
  // The clips that have a skin of their own, of whatever kind: one `Skin` row writes it to each of
  // them (the single-kind sections below have their own row).
  const skinSelection = acrossSkinOf(
    found.map((place) => place.clip),
    shapeOf(state.timeline),
    currentStyles(),
    styled,
    primaryPlayfieldLook(state.timeline),
  );
  const across = skinSelection !== null;
  if (skinSelection !== null) {
    rows.push(
      withTip(
        section('Skin'),
        'The skin of every selected clip that has one. Each clip keeps its own.',
      ),
      ...selectionSkinRows(ctx, skinSelection),
    );
  }
  // Game sound clips: their levels are written to each of them together (one step).
  const gameSounds = found.flatMap((place): GameplayAudioClip[] =>
    place.clip.kind === 'gameplayAudio' ? [place.clip] : [],
  );
  if (gameSounds.length > 0) {
    rows.push(
      withTip(
        section('Game sound'),
        'The levels of the selected game sound clips. Each clip keeps its own.',
      ),
      ...stemRows(ctx, gameSounds),
      hitsoundsRow(ctx, gameSounds),
      ...(across ? [] : [gameSoundSkinRow(ctx, gameSounds)]),
    );
  }
  // Playfield clips and failure effects: the skin and the gameplay look are written to each of them
  // together (one step); the `Skin` and `Ignore beatmap skin` rows are the selection's when it has them.
  const playfields = found.flatMap((place): (PlayfieldClip | FailClip)[] =>
    place.clip.kind === 'playfield' || place.clip.kind === 'fail' ? [place.clip] : [],
  );
  rows.push(...skinRows(ctx, playfields, { skin: across, ignoreBeatmapSkin: across }));
  // Reset reaches every clip that has a transform; its values are not edited for several at once.
  const moved = found.filter((place) => 'transform' in place.clip);
  if (moved.length > 0) {
    rows.push(
      transformHeading(
        ctx,
        moved.map((place) => place.clip.id),
        'Reset the transform of the selected clips to their default place',
      ),
    );
  }
  for (const place of found) {
    rows.push(
      namedInfoRow(
        place.track.name === '' ? trackLabel(place.kind, place.trackIndex) : place.track.name,
        clipName(place.clip),
      ),
    );
  }
  const buttons: HTMLElement[] = [
    button('Disable all', 'disable-all', () => {
      state.edit({ op: 'setEnabled', clips: [...clips], enabled: false, alone: false });
    }),
    button('Enable all', 'enable-all', () => {
      state.edit({ op: 'setEnabled', clips: [...clips], enabled: true, alone: false });
    }),
    button('Delete all', 'delete-all', () => {
      if (state.edit({ op: 'delete', clips: [...clips], alone: false }).ok) state.selectClip(null);
    }),
  ];
  buttons.push(
    button('Link', 'link-clips', () => {
      state.edit({ op: 'link', clips: [...clips] });
    }),
  );
  if (clips.some((id) => linkOf(state.timeline, id) !== undefined)) {
    buttons.push(
      button('Unlink', 'unlink-clips', () => {
        state.edit({ op: 'unlink', clips: [...clips] });
      }),
    );
  }
  rows.push(actions(...buttons));
  return rows;
}

/** A track selected by its header, and where it is in its list. */
type TrackEntry =
  | { kind: 'video'; index: number; track: VideoTrack }
  | { kind: 'audio'; index: number; track: AudioTrack };

/** One or more tracks selected by their headers. */
export function trackPanel(ctx: PanelContext, tracks: readonly string[]): HTMLElement[] {
  const { state } = ctx;
  const timeline = state.timeline;
  const found: TrackEntry[] = tracks.flatMap((id): TrackEntry[] => {
    const video = timeline.video.findIndex((track) => track.id === id);
    if (video >= 0) return [{ kind: 'video', index: video, track: timeline.video[video]! }];
    const audio = timeline.audio.findIndex((track) => track.id === id);
    return audio >= 0 ? [{ kind: 'audio', index: audio, track: timeline.audio[audio]! }] : [];
  });
  if (found.length === 0) return [];
  if (found.length > 1) {
    return [
      head('Selection', `${found.length} tracks`),
      ...found.map((entry) =>
        infoRow(trackLabel(entry.kind, entry.index), entry.track.name || 'Track'),
      ),
      actions(
        withTip(
          button('Group', 'group-tracks', () => {
            groupSelection(state);
          }),
          'Gathers tracks of one kind in a folder you can move, hide and adjust together',
        ),
      ),
    ];
  }
  const entry = found[0]!;
  const { track } = entry;
  const label = trackLabel(entry.kind, entry.index);
  const name = el('input', {
    attrs: {
      type: 'text',
      value: track.name,
      maxlength: '40',
      'aria-label': 'Track name',
      'data-field': 'track-name',
    },
  });
  name.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') name.blur();
  });
  name.addEventListener('change', () => {
    state.edit({ op: 'setTrack', track: track.id, patch: { name: name.value.trim() } });
  });
  const flag = (
    text: string,
    key: 'locked' | 'disabled' | 'muted',
    checked: boolean,
  ): HTMLElement =>
    formRow(
      text,
      createSwitch({
        label: text,
        name: `track-${key}`,
        checked,
        onChange: (value) =>
          state.edit({ op: 'setTrack', track: track.id, patch: { [key]: value } }),
      }),
      `track:${key}`,
    );
  const rows: HTMLElement[] = [
    head(entry.kind === 'video' ? 'Video track' : 'Audio track', `${label} ${track.name}`.trim()),
    formRow('Name', el('label', { class: 'input input--sm' }, [name]), 'track:name'),
    flag('Locked', 'locked', track.locked),
  ];
  if (entry.kind === 'video' && track.kind === 'video') {
    rows.push(flag('Hidden', 'disabled', track.disabled));
  } else if (track.kind === 'audio') {
    rows.push(
      flag('Muted', 'muted', track.muted),
      formRow(
        'Volume',
        numberField({
          value: track.volumeDb,
          name: 'track-volume',
          unit: 'dB',
          scrub: {
            perPixel: 0.1,
            min: -60,
            max: 12,
            decimals: 1,
            live: (value) =>
              state.previewEdit({ op: 'setTrack', track: track.id, patch: { volumeDb: value } }),
            end: () => {
              state.finish(`Volume of ${label}`);
            },
            cancel: () => state.cancel(),
          },
          onCommit: (value) =>
            state.edit({
              op: 'setTrack',
              track: track.id,
              patch: { volumeDb: Math.min(12, Math.max(-60, value)) },
            }),
        }),
        'track:volume',
      ),
    );
  }
  rows.push(infoRow('Clips', String(track.clips.length)));
  return rows;
}

/** A stretch of empty time on a track, selected: its length, closing it, why it cannot be closed. */
export function gapPanel(ctx: PanelContext): HTMLElement[] {
  const { state } = ctx;
  const gap = state.selected.gap;
  if (gap === null) return [];
  const timeline = state.timeline;
  const index = timeline.video.findIndex((track) => track.id === gap.track);
  const kind = index >= 0 ? 'video' : 'audio';
  const at = index >= 0 ? index : timeline.audio.findIndex((track) => track.id === gap.track);
  return [
    head('Empty space', `${formatLength(gap.end - gap.start)} on ${trackLabel(kind, at)}`),
    infoRow('From', formatTenths(gap.start)),
    infoRow('To', formatTenths(gap.end)),
    actions(
      withTip(
        button('Close gap', 'close-gap', () => {
          state.edit({ op: 'closeGap', track: gap.track, at: gap.start });
        }),
        'Pulls the clips after the gap earlier. If a locked track or a link stops that, the status line says what.',
      ),
    ),
  ];
}

/** The inspector's Beatmap section of the cards that show the website's beatmap values. */

import {
  BEATMAP_FIELDS,
  BEATMAP_LIMITS,
  BEATMAP_STATUSES,
  BEATMAP_STATUS_NAMES,
  beatmapFieldsOf,
  beatmapValues,
} from '@ord/core';
import type { BeatmapField, BeatmapOverrides } from '@ord/core';
import type { SceneClip } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { wholeNumber } from '../../ui/player-numbers.ts';
import { Select } from '../../ui/select.ts';
import { beatmapNeeds } from '../../project/website-needs.ts';
import type { PanelContext } from './context.ts';
import { allSame, ownValueRow, valueTextControl } from './own-value-rows.ts';
import { ownValuesTip, section, withTip } from './parts.ts';
import { DAY_FORMAT, dayText, parseDay } from './row-field-rules.ts';

const LABELS: Readonly<Record<BeatmapField, string>> = {
  status: 'Status',
  favourites: 'Favourites',
  playCount: 'Plays',
  rankedDate: 'Ranked date',
};

const COUNT = wholeNumber(BEATMAP_LIMITS.count, false);
const DAYS = {
  min: Date.UTC(BEATMAP_LIMITS.year.min, 0, 1),
  max: Date.UTC(BEATMAP_LIMITS.year.max, 11, 31),
};

function parseRankedDate(raw: string): string | undefined {
  const day = parseDay(raw, DAYS);
  return day === undefined ? undefined : dayText(day);
}

/** The value of a field as its row writes it; empty for none. */
function textOf(field: BeatmapField, value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return field === 'status'
    ? BEATMAP_STATUS_NAMES[value as NonNullable<BeatmapOverrides['status']>]
    : String(value);
}

function untypedText(ctx: PanelContext, clip: SceneClip, field: BeatmapField): string {
  const { [field]: _, ...others } = clip.beatmap ?? {};
  return textOf(field, beatmapValues(others, ctx.sceneData?.beatmap.online ?? null)[field]);
}

/** Nothing when no card's style shows a beatmap value. */
export function clipBeatmapRows(ctx: PanelContext, cards: readonly SceneClip[]): HTMLElement[] {
  const styles = currentStyles();
  const shown = cards.map((clip) => ({
    clip,
    fields: beatmapFieldsOf(styles, { type: clip.scene, styleId: clip.styleId }),
  }));
  const data = beatmapValues(undefined, ctx.sceneData?.beatmap.online ?? null);
  const rows = BEATMAP_FIELDS.flatMap((field) => {
    const those = shown.filter(({ fields }) => fields.includes(field)).map(({ clip }) => clip);
    return those.length === 0
      ? []
      : [fieldRow(ctx, field, those, textOf(field, data[field]), cards.length)];
  });
  if (rows.length === 0) return [];
  const line = ctx.websiteLine('beatmap', () => beatmapNeeds(styles, cards));
  const heading = withTip(section('Beatmap'), ownValuesTip(cards.length > 1));
  return [heading, ...(line === null ? [] : [line]), ...rows];
}

function fieldRow(
  ctx: PanelContext,
  field: BeatmapField,
  those: readonly SceneClip[],
  website: string,
  selected: number,
): HTMLElement {
  const label = LABELS[field];
  const clips = those.map((clip) => clip.id);
  const own = those.map((clip) => clip.beatmap?.[field]);
  const typed = own.some((value) => value !== undefined);
  const untyped = those.map((clip) => untypedText(ctx, clip, field));
  const mixed = !allSame(own) || (!typed && !allSame(untyped));
  const hint = untyped[0]!;
  const write = (value: BeatmapOverrides[BeatmapField]): void => {
    void ctx.state.edit({ op: 'setBeatmap', clips, field, value });
  };
  const reset = (): void => {
    void ctx.state.edit({ op: 'resetBeatmap', clips, fields: [field] });
  };
  let tip = field === 'rankedDate' ? `Typed as ${DAY_FORMAT}. ` : '';
  if (selected > 1) tip += `Shown by ${those.length} of the ${selected} selected clips.`;
  else if (typed) tip += `Typed in. The website: ${website === '' ? 'none' : website}.`;
  else if (hint === '' && website !== '')
    tip += 'The status typed here has no date: the look leaves it out until one is typed.';
  else if (hint === '') tip += 'The website gives none: the look leaves it out until one is typed.';
  else tip += 'From the website.';
  return ownValueRow({
    prop: `beatmap:${field}`,
    label,
    control:
      field === 'status'
        ? statusControl(mixed ? 'mixed' : those[0]!.beatmap?.status, hint, write)
        : valueTextControl<string | number>({
            name: `beatmap-${field}`,
            label,
            typed: mixed ? '' : textOf(field, own[0]),
            hint,
            mixed,
            number: true,
            maxLength: 16,
            parse: (raw) =>
              field === 'rankedDate' ? parseRankedDate(raw) : (COUNT.parse(raw) ?? undefined),
            write: (value) => write(value as BeatmapOverrides[BeatmapField]),
            reset,
          }),
    typed,
    reset,
    resetName: `beatmap-reset-${field}`,
    resetTip: 'Back to the data’s value',
    tip,
  });
}

/** While the cards follow the data none is selected, so that the data's own status can be picked too. */
function statusControl(
  value: BeatmapOverrides['status'] | 'mixed',
  hint: string,
  write: (value: BeatmapOverrides['status']) => void,
): HTMLElement {
  const own = value === 'mixed' ? undefined : value;
  const select = new Select<NonNullable<BeatmapOverrides['status']>>({
    label: LABELS.status,
    name: 'beatmap-status',
    small: true,
    options: BEATMAP_STATUSES.map((status) => ({
      value: status,
      label: BEATMAP_STATUS_NAMES[status],
    })),
    value: own ?? null,
    emptyLabel: value === 'mixed' ? 'Mixed' : hint === '' ? '—' : hint,
    onChange: write,
  });
  if (own === undefined) select.element.classList.add('studio-score-choice--started');
  return select.element;
}

import { SCENE_FIELDS } from '../scenes/scene-data.ts';
import { dict } from './catalogue.ts';
import type { ExprType } from './catalogue.ts';

const TEXT_FIELDS: ReadonlySet<string> = new Set([
  'player.name',
  'player.playedAt',
  'player.country',
  'player.badges',
  'beatmap.title',
  'beatmap.artist',
  'beatmap.version',
  'beatmap.creator',
  'beatmap.status',
  'beatmap.rankedDate',
  'play.grade',
  'play.mods',
  'play.calculator',
]);

/**
 * The raw fields of a scene a pack for a scene can read (the same names the scene templates
 * use), by type; text fields come ready to show, the others as plain numbers to format with
 * `fixed`, `thousands` and `pad`.
 */
export const SCENE_FIELD_TYPES: Readonly<Record<string, ExprType>> = dict(
  Object.fromEntries(
    SCENE_FIELDS.map((field) => [field, TEXT_FIELDS.has(field) ? 'text' : 'number']),
  ),
);

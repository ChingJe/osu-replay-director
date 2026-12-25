/**
 * A failure effect as versions 0.1.0 to 0.4.0 stored it: with the `style` chosen for it and the
 * theme the style "freeze" was drawn with.
 */
import { CLASSIC_THEME } from '../packages/core/src/theme/theme.ts';

/** A copy of `value`, any stored data, whose failure effects are stored with `style`. */
export function withStoredFailStyle<T>(value: T, style: string): T {
  return JSON.parse(JSON.stringify(value), (_key, entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return entry;
    const clip = entry as Record<string, unknown>;
    if (clip.kind === 'fail') return { ...clip, style, theme: CLASSIC_THEME };
    const rules = clip.failure as Record<string, unknown> | null | undefined;
    return typeof rules === 'object' && rules !== null && 'effectMs' in rules
      ? { ...clip, failure: { ...rules, style } }
      : clip;
  }) as T;
}

/** A copy of `value` whose failure effects are stored as the current version stores them. */
export function withoutStoredFailStyle<T>(value: T): T {
  return JSON.parse(JSON.stringify(value), (_key, entry: unknown) => {
    if (typeof entry !== 'object' || entry === null) return entry;
    const clip = entry as Record<string, unknown>;
    if (clip.kind === 'fail') {
      const { style: _style, theme: _theme, ...rest } = clip;
      return rest;
    }
    const rules = clip.failure as Record<string, unknown> | null | undefined;
    if (typeof rules !== 'object' || rules === null || !('effectMs' in rules)) return clip;
    const { style: _style, ...rest } = rules;
    return { ...clip, failure: rest };
  }) as T;
}

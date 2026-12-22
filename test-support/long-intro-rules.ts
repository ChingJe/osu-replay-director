import { DEFAULT_TIMELINE_RULES } from '../packages/core/src/edit/rules.ts';
import type { TimelineRules } from '../packages/core/src/edit/rules.ts';

export const LONG_INTRO_RULES: Readonly<TimelineRules> = Object.freeze({
  ...DEFAULT_TIMELINE_RULES,
  intro: Object.freeze({
    ...DEFAULT_TIMELINE_RULES.intro,
    playerCard: Object.freeze({ enabled: true, duration: 5000 }),
    beatmapCard: Object.freeze({ enabled: true, duration: 5000 }),
  }),
});

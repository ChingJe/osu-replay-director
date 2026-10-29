/**
 * The scenes of a video besides the gameplay: the intro cards (player card, then beatmap card),
 * the results of the outro, and `failCard`, the card after a failure effect. A leaf module, so
 * that the layout (which places elements in scenes) and the program (which times them) can both
 * name them.
 */
export const SCENE_KINDS = ['playerCard', 'beatmapCard', 'results', 'failCard'] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];

/**
 * The scenes of a video besides the gameplay: the intro cards (player card, then beatmap card)
 * and the results of the outro (which a failed play gets too, after its failure effect). A leaf
 * module, so that the layout (which places elements in scenes) and the program (which times
 * them) can both name them.
 */
export const SCENE_KINDS = ['playerCard', 'beatmapCard', 'results'] as const;
export type SceneKind = (typeof SCENE_KINDS)[number];

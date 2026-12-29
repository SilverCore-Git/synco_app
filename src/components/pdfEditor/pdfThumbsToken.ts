import { createCapabilityToken } from '@embedpdf/vue/runtime';
import type { StageCapability } from '@embedpdf/vue/stage';

/** Deuxième vue (Stage) du même document : la colonne des miniatures, qui ne monte que les pages visibles. */
export const THUMBS_STAGE_ID = 'stage-thumbs';
export const ThumbsToken = createCapabilityToken<StageCapability>(THUMBS_STAGE_ID);

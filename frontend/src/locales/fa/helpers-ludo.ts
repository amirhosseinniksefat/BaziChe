import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'روی خانهٔ مشخص‌شده بزن یا مهره رو همون‌جا رها کن.',
    'helpers.ludo.touch.pick': 'برای دیدن مسیر، مهره رو لمس کن یا بکش.'
};

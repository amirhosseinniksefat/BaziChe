import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': '轻点标记的格子，或把棋子拖到那里松手。',
    'helpers.ludo.touch.pick': '轻点或拖动棋子查看路线。'
};

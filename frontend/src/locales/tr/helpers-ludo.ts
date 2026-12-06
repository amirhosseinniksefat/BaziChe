import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'İşaretli kareye dokun veya piyonu oraya bırak.',
    'helpers.ludo.touch.pick': 'Yolu görmek için piyona dokun veya onu sürükle.'
};

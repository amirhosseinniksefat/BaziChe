import type { Dictionary } from '../en/index.ts';
import type { helpersLudo as reference } from '../en/helpers-ludo.ts';

export const helpersLudo: Pick<Dictionary, keyof typeof reference> = {
    'helpers.ludo.touch.land': 'चिह्नित खाने को छुएँ या गोटी वहीं छोड़ें।',
    'helpers.ludo.touch.pick': 'चाल देखने के लिए गोटी को छुएँ या खींचें।'
};

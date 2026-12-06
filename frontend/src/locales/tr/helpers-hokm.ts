import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': 'Kartı kaldırmak için dokun veya masaya sürükle.',
    'helpers.hokm.tapAgain': 'Oynamak için işaretli yere veya kaldırdığın karta dokun.',
    'helpers.hokm.lead': 'Eli açar.',
    'helpers.hokm.lead.trump': 'Kozla açar: elinde koz olan herkes koz oynamak zorunda.',
    'helpers.hokm.ahead': 'Şimdilik eli alıyor.',
    'helpers.hokm.ahead.trump': 'Koz, şimdilik eli alıyor.',
    'helpers.hokm.wins': 'Eli alır.',
    'helpers.hokm.wins.trump': 'Koz, eli alır.',
    'helpers.hokm.loses': 'Bu eli alamaz.',
    'helpers.hokm.loses.trump': 'Koz ama yere daha büyük bir koz atılmış.'
};

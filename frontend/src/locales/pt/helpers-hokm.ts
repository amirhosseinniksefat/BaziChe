import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': 'Toque numa carta para levantá-la ou arraste-a para a mesa.',
    'helpers.hokm.tapAgain': 'Toque na marca ou na carta levantada para jogá-la.',
    'helpers.hokm.lead': 'Abre a vaza.',
    'helpers.hokm.lead.trump': 'Abre com trunfo: todo mundo tem que jogar trunfo enquanto tiver.',
    'helpers.hokm.ahead': 'Está levando a vaza por enquanto.',
    'helpers.hokm.ahead.trump': 'Um trunfo, e está levando a vaza por enquanto.',
    'helpers.hokm.wins': 'Leva a vaza.',
    'helpers.hokm.wins.trump': 'Um trunfo, e leva a vaza.',
    'helpers.hokm.loses': 'Não leva esta vaza.',
    'helpers.hokm.loses.trump': 'Um trunfo, mas já tem um trunfo maior na mesa.'
};

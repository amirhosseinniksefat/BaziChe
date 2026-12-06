import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': 'Коснитесь карты, чтобы поднять её, или перетащите на сукно.',
    'helpers.hokm.tapAgain': 'Коснитесь отметки или поднятой карты, чтобы сыграть.',
    'helpers.hokm.lead': 'Начинает взятку.',
    'helpers.hokm.lead.trump': 'Заход с козыря: все должны класть козырь, пока он у них есть.',
    'helpers.hokm.ahead': 'Пока забирает взятку.',
    'helpers.hokm.ahead.trump': 'Козырь, и пока он забирает взятку.',
    'helpers.hokm.wins': 'Забирает взятку.',
    'helpers.hokm.wins.trump': 'Козырь, и он забирает взятку.',
    'helpers.hokm.loses': 'Эту взятку не взять.',
    'helpers.hokm.loses.trump': 'Козырь, но старший козырь уже лежит.'
};

import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.lead': 'Abre la baza.',
    'helpers.hokm.lead.trump': 'Abre con triunfo: todos tienen que jugar triunfo mientras les quede.',
    'helpers.hokm.ahead': 'Por ahora gana la baza.',
    'helpers.hokm.ahead.trump': 'Un triunfo, y por ahora gana la baza.',
    'helpers.hokm.wins': 'Gana la baza.',
    'helpers.hokm.wins.trump': 'Un triunfo, y gana la baza.',
    'helpers.hokm.loses': 'No puede ganar esta baza.',
    'helpers.hokm.loses.trump': 'Un triunfo, pero ya hay uno más alto en la mesa.'
};

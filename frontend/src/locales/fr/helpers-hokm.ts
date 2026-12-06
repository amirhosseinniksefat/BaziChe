import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': 'Touchez une carte pour la soulever ou glissez-la sur le tapis.',
    'helpers.hokm.tapAgain': 'Touchez la marque ou la carte soulevée pour la jouer.',
    'helpers.hokm.lead': 'Ouvre la levée.',
    'helpers.hokm.lead.trump': 'Ouvre à l’atout : chacun doit jouer atout tant qu’il en a.',
    'helpers.hokm.ahead': 'Remporte la levée pour l’instant.',
    'helpers.hokm.ahead.trump': 'Un atout, qui remporte la levée pour l’instant.',
    'helpers.hokm.wins': 'Remporte la levée.',
    'helpers.hokm.wins.trump': 'Un atout, qui remporte la levée.',
    'helpers.hokm.loses': 'Ne peut pas remporter cette levée.',
    'helpers.hokm.loses.trump': 'Un atout, mais un atout plus fort est déjà posé.'
};

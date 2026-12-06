import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': 'पत्ता उठाने के लिए उसे छुएँ या खींचकर मेज़ पर छोड़ें।',
    'helpers.hokm.tapAgain': 'पत्ता खेलने के लिए निशान या उठाए हुए पत्ते को छुएँ।',
    'helpers.hokm.lead': 'हाथ की शुरुआत करता है।',
    'helpers.hokm.lead.trump': 'तुरुप से शुरुआत: जब तक किसी के पास तुरुप है, उसे तुरुप ही चलनी होगी।',
    'helpers.hokm.ahead': 'अभी तक हाथ इसी का है।',
    'helpers.hokm.ahead.trump': 'तुरुप है, और अभी तक हाथ इसी का है।',
    'helpers.hokm.wins': 'हाथ जीत लेता है।',
    'helpers.hokm.wins.trump': 'तुरुप है, और हाथ जीत लेता है।',
    'helpers.hokm.loses': 'यह हाथ नहीं जीत सकता।',
    'helpers.hokm.loses.trump': 'तुरुप है, पर इससे बड़ी तुरुप पहले ही पड़ चुकी है।'
};

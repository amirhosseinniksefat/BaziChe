import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': '轻点手牌将其抬起，也可以将牌拖到桌面上。',
    'helpers.hokm.tapAgain': '轻点标记处或已抬起的牌即可出牌。',
    'helpers.hokm.lead': '首出这一墩。',
    'helpers.hokm.lead.trump': '首出将牌：手里有将牌的人都必须跟将牌。',
    'helpers.hokm.ahead': '目前赢着这一墩。',
    'helpers.hokm.ahead.trump': '将牌，目前赢着这一墩。',
    'helpers.hokm.wins': '赢下这一墩。',
    'helpers.hokm.wins.trump': '将牌，赢下这一墩。',
    'helpers.hokm.loses': '赢不了这一墩。',
    'helpers.hokm.loses.trump': '将牌，但已经有更大的将牌出了。'
};

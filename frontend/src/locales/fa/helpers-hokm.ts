import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': 'کارت رو لمس کن تا بالا بیاد، یا بکش و روی میز رها کن.',
    'helpers.hokm.tapAgain': 'برای بازی، روی جای مشخص‌شده یا کارت بالااومده بزن.',
    'helpers.hokm.lead': 'این دست رو شروع می‌کنه.',
    'helpers.hokm.lead.trump': 'با حکم شروع می‌کنه: هر کی حکم داره باید حکم بندازه.',
    'helpers.hokm.ahead': 'فعلاً این دست رو می‌بره.',
    'helpers.hokm.ahead.trump': 'حکمه و فعلاً این دست رو می‌بره.',
    'helpers.hokm.wins': 'این دست رو می‌بره.',
    'helpers.hokm.wins.trump': 'حکمه و این دست رو می‌بره.',
    'helpers.hokm.loses': 'این دست رو نمی‌بره.',
    'helpers.hokm.loses.trump': 'حکمه، ولی یه حکم بالاتر قبلاً اومده.'
};

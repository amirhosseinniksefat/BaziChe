import type { Dictionary } from '../en/index.ts';
import type { helpersHokm as reference } from '../en/helpers-hokm.ts';

export const helpersHokm: Pick<Dictionary, keyof typeof reference> = {
    'helpers.hokm.touchPick': 'المس البطاقة لرفعها، أو اسحبها إلى الطاولة.',
    'helpers.hokm.tapAgain': 'العب بلمس الموضع المحدد أو البطاقة المرفوعة.',
    'helpers.hokm.lead': 'تبدأ الأكلة.',
    'helpers.hokm.lead.trump': 'تبدأ بورقة حكم: على الجميع لعب الحكم ما دام معهم منه.',
    'helpers.hokm.ahead': 'تكسب الأكلة حتى الآن.',
    'helpers.hokm.ahead.trump': 'ورقة حكم، وتكسب الأكلة حتى الآن.',
    'helpers.hokm.wins': 'تكسب الأكلة.',
    'helpers.hokm.wins.trump': 'ورقة حكم، وتكسب الأكلة.',
    'helpers.hokm.loses': 'لا تكسب هذه الأكلة.',
    'helpers.hokm.loses.trump': 'ورقة حكم، لكن نزلت ورقة حكم أعلى منها.'
};

import { componentScope, createMemo, Show, untrack, useHead, useNavigate, useQuery } from 'azerothjs';

import { PACK_BONUS_PERCENT } from '../../../../../backend/src/contract.ts';
import '../../../locales/wallet-catalogue.ts';
import '../../../shared/icons/all.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import OfferTiles from '../../../shared/ui/offer-tiles.ts';
import Page from '../../../shared/ui/page.ts';
import PageHeader from '../../../shared/ui/page-header.ts';
import Panel from '../../../shared/ui/panel.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import Stack from '../../../shared/ui/stack.ts';
import { diamondOffer, followOrder, orderLine, returnOf } from '../lib/diamonds.ts';

/**
 * Where Diamonds are bought with money: every pack, smallest first, each with what it adds free on
 * top. Picking one opens its payment page (`diamond-pay.page.ts`), where the way to pay is chosen.
 *
 * A gateway sends the buyer back here with `order` in the address, paid or not, and its own
 * reference beside it (`returnOf`). The page hands those to the server, which verifies the payment, then
 * follows the order and says where it stands: waiting for the provider, paid and on its way, in the
 * wallet, or not paid. It never claims a payment the server has not confirmed with the provider.
 */
export default function DiamondsPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const { navigate } = useNavigate();
        const query = useQuery();
        const offer = diamondOffer();
        const packs = createMemo(() => offer.data()?.packs ?? null);
        const failed = createMemo(() => packs() === null && offer.error() !== null);
        const returned = untrack(() => query());
        const followed = typeof returned.order === 'string'
            ? followOrder(returned.order, returnOf(returned))
            : null;
        const news = createMemo(() =>
        {
            const view = followed?.order() ?? null;

            if (view !== null)
            {
                const line = orderLine(view);

                return { tone: line.tone, text: locale.t(line.key, { amount: view.diamonds + view.bonus }) };
            }

            return followed?.lost() === true ? { tone: 'danger' as const, text: locale.t('diamonds.order.unknown') } : null;
        });
        const tiles = createMemo(() => (packs() ?? []).map((pack) => ({
            id: String(pack.diamonds),
            amount: locale.n(pack.diamonds),
            extra: locale.t('diamonds.bonus', { amount: pack.bonus }),
            note: locale.t('diamonds.total', { amount: pack.total })
        })));

        useHead({ title: () => locale.t('diamonds.title') });

        return Page({
            get label() { return locale.t('diamonds.title'); },
            width: 'narrow',
            children: [
                PageHeader({
                    get title() { return locale.t('diamonds.title'); },
                    get lead() { return locale.t('diamonds.lead', { percent: PACK_BONUS_PERCENT }); }
                }),
                Stack({
                    gap: 4,
                    children: [
                Show({
                    get when() { return news() !== null; },
                    children: () => Panel({ get tone() { return news()!.tone; }, children: () => news()!.text })
                }),
                Show({
                    get when() { return packs() !== null; },
                    fallback: () => Show({
                        get when() { return failed(); },
                        fallback: () => Skeleton({ lines: 4 }),
                        children: () => ErrorState({ get error() { return offer.error(); }, onRetry: () => void offer.refetch() })
                    }),
                    children: () => OfferTiles({
                        get items() { return tiles(); },
                        icon: 'gem',
                        get label() { return locale.t('diamonds.packs'); },
                        onPick: (id) => navigate(`/app/diamonds/${ id }`)
                    })
                })
                    ]
                })
            ]
        });
    });
}

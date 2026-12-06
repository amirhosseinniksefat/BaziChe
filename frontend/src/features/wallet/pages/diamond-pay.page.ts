import { componentScope, createMemo, createSignal, Show, untrack, useHead, useParams } from 'azerothjs';

import { bonusOf, isPack, totalOf, type PayMethod } from '../../../../../backend/src/contract.ts';
import { client } from '../../../shared/api/api.ts';
import '../../../locales/wallet-catalogue.ts';
import '../../../shared/icons/all.ts';
import type { IconName } from '../../../shared/icons/registry.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import EmptyState from '../../../shared/ui/empty-state.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import OptionRows from '../../../shared/ui/option-rows.ts';
import Page from '../../../shared/ui/page.ts';
import PageHeader from '../../../shared/ui/page-header.ts';
import Panel from '../../../shared/ui/panel.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import Stack from '../../../shared/ui/stack.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { diamondOffer, priceText, whyNotPaid } from '../lib/diamonds.ts';

const METHOD_ICON: Record<PayMethod, IconName> = { zarinpal: 'bank-card', zibal: 'bank-card' };

const METHOD_NAME: Record<PayMethod, MessageKey> = { zarinpal: 'diamonds.method.zarinpal', zibal: 'diamonds.method.zibal' };

const METHOD_LINE: Record<PayMethod, MessageKey> = { zarinpal: 'diamonds.method.zarinpalLine', zibal: 'diamonds.method.zibalLine' };

/**
 * How one pack is paid for. Each way to pay is a row with its price; picking one asks the server to
 * open the payment and goes straight to the provider's own page. A way the server has not set up is
 * still drawn, greyed, with why, so nobody wonders where it went. While one opens, every row holds
 * still; a refusal is said under the rows and the rows come back.
 */
export default function DiamondPayPage()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const params = useParams();
        const asked = untrack(() => Number(params().pack));
        const pack = isPack(asked) ? asked : null;
        const offer = diamondOffer();
        const methods = createMemo(() => offer.data()?.methods ?? null);
        const failed = createMemo(() => methods() === null && offer.error() !== null);
        const [busy, setBusy] = createSignal<string | null>(null);
        const [refusal, setRefusal] = createSignal<MessageKey | null>(null);
        const rows = createMemo(() => (pack === null ? [] : (methods() ?? []).map((method) =>
        {
            const price = priceText(pack, method, locale.n);

            return {
                id: method.id,
                icon: METHOD_ICON[method.id],
                title: locale.t(METHOD_NAME[method.id]),
                line: method.ready ? locale.t(METHOD_LINE[method.id]) : locale.t('diamonds.method.off'),
                ...(price === null ? {} : { end: price }),
                disabled: !method.ready
            };
        })));

        const pay = async (id: string) =>
        {
            if (pack === null || busy() !== null)
            {
                return;
            }

            setBusy.set(id);
            setRefusal.set(null);

            try
            {
                const payment = await client.diamonds.pay({ input: { diamonds: pack, method: id as PayMethod } });

                window.location.assign(payment.url);
            }
            catch (error)
            {
                setRefusal.set(whyNotPaid(error));
                setBusy.set(null);
            }
        };

        useHead({ title: () => locale.t('diamonds.payTitle') });

        return Page({
            get label() { return locale.t('diamonds.payTitle'); },
            width: 'narrow',
            children: () => (pack === null
                ? EmptyState({
                    icon: 'gem',
                    get title() { return locale.t('diamonds.noPack'); },
                    get action() { return locale.t('diamonds.allPacks'); },
                    to: '/app/diamonds'
                })
                : [
                    PageHeader({
                        get title() { return locale.t('diamonds.payFor', { amount: totalOf(pack) }); },
                        get lead() { return locale.t('diamonds.payLead', { amount: pack, bonus: bonusOf(pack) }); }
                    }),
                    Stack({
                        gap: 3,
                        children: [
                    Show({
                        get when() { return methods() !== null; },
                        fallback: () => Show({
                            get when() { return failed(); },
                            fallback: () => Skeleton({ lines: 2, avatar: true }),
                            children: () => ErrorState({ get error() { return offer.error(); }, onRetry: () => void offer.refetch() })
                        }),
                        children: () => OptionRows({
                            get items() { return rows(); },
                            get label() { return locale.t('diamonds.methods'); },
                            get busy() { return busy(); },
                            onPick: (id) => void pay(id)
                        })
                    }),
                    Show({
                        get when() { return refusal() !== null; },
                        children: () => Panel({ tone: 'danger', children: () => locale.t(refusal()!) })
                    })
                        ]
                    })
                ])
        });
    });
}

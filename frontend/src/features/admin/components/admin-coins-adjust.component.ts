import { createSignal, h, Show, componentScope } from 'azerothjs';

import { client } from '../../../shared/api/api.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import Button from '../../../shared/ui/button.ts';
import Field from '../../../shared/ui/field.ts';
import Input from '../../../shared/ui/input.ts';
import { foldHandle, whyStaffRefused } from '../lib/staff-words.ts';
import ReasonSheet from './reason-sheet.component.ts';

/** The most coins one adjustment moves either way: the server bounds it the same. */
const AMOUNT_MOST = 1_000_000;

/**
 * Coins moved for a person by hand: a handle, an amount either way, and a reason. A positive
 * amount gives, a negative one takes — never below zero — and the reason is asked on the
 * confirm step, so the log always carries who moved what for whom and why.
 */
export default function AdminCoinsAdjust()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const overlay = useOverlay();
        const [handle, setHandle] = createSignal('');
        const [amount, setAmount] = createSignal('');
        const [handleTold, setHandleTold] = createSignal(null as string | null);
        const [amountTold, setAmountTold] = createSignal(null as string | null);
        const [done, setDone] = createSignal(null as { handle: string; coins: number } | null);

        const save = async () =>
        {
            const named = foldHandle(handle());
            const value = Number(amount().trim());

            setHandleTold.set(named === '' ? locale.t('admin.coins.adjust.noHandle') : null);
            setAmountTold.set(!Number.isInteger(value) || value === 0 || Math.abs(value) > AMOUNT_MOST
                ? locale.t('admin.coins.adjust.badAmount') : null);

            if (named === '' || !Number.isInteger(value) || value === 0 || Math.abs(value) > AMOUNT_MOST)
            {
                return;
            }

            const ask = value > 0
                ? locale.t('admin.coins.adjust.askGive', { handle: named, amount: locale.n(value) })
                : locale.t('admin.coins.adjust.askTake', { handle: named, amount: locale.n(-value) });
            const reason = await overlay.open(ReasonSheet, { title: ask, confirm: locale.t('admin.coins.adjust.save') }, { label: locale.t('admin.coins.adjust.title') }).closed;

            if (typeof reason !== 'string')
            {
                return;
            }

            try
            {
                const moved = await client.admin.adjustCoins({ input: { handle: named, amount: value, reason } });
                setDone.set(moved);
                setHandle.set('');
                setAmount.set('');
                useToasts().show({ kind: 'success', text: locale.t('admin.coins.adjust.done', { handle: named }) });
            }
            catch (error)
            {
                useToasts().show({ kind: 'warning', text: locale.t(whyStaffRefused(error)), dedupe: 'admin-coins-adjust' });
            }
        };

        return h('section', { class: 'flex flex-col gap-4', 'aria-labelledby': 'admin-coins-adjust' },
            h('div', { class: 'flex flex-col gap-1' },
                h('h2', { id: 'admin-coins-adjust', class: 'title text-ui-2xl text-text' }, () => locale.t('admin.coins.adjust.title')),
                h('p', { class: 'text-ui-md text-muted' }, () => locale.t('admin.coins.adjust.lead'))
            ),
            h('div', { class: 'flex flex-col gap-3 rounded-panel border border-line bg-field p-4' },
                Show({
                    get when() { return done() !== null; },
                    children: () => h('p', { class: 'text-ui-sm font-semibold text-live', 'data-coins-done': true },
                        () => locale.t('admin.coins.adjust.left', { handle: done()!.handle, amount: locale.n(done()!.coins) }))
                }),
                Field({
                    id: 'admin-coins-handle',
                    get label() { return locale.t('admin.coins.adjust.handle'); },
                    get error() { return handleTold(); },
                    children: () => Input({
                        id: 'admin-coins-handle',
                        get value() { return handle(); },
                        autocomplete: 'off',
                        get invalid() { return handleTold() !== null; },
                        get describedBy() { return handleTold() !== null ? 'admin-coins-handle-error' : undefined; },
                        onInput: (value) =>
                        {
                            setHandle.set(value);
                            setHandleTold.set(null);
                        },
                        get onEnter() { return save; }
                    })
                }),
                Field({
                    id: 'admin-coins-amount',
                    get label() { return locale.t('admin.coins.adjust.amount'); },
                    get hint() { return locale.t('admin.coins.adjust.amountHint'); },
                    get error() { return amountTold(); },
                    children: () => Input({
                        id: 'admin-coins-amount',
                        get value() { return amount(); },
                        inputmode: 'numeric',
                        autocomplete: 'off',
                        enterkeyhint: 'send',
                        get invalid() { return amountTold() !== null; },
                        get describedBy() { return amountTold() !== null ? 'admin-coins-amount-error' : 'admin-coins-amount-hint'; },
                        onInput: (value) =>
                        {
                            setAmount.set(value);
                            setAmountTold.set(null);
                        },
                        get onEnter() { return save; }
                    })
                }),
                Button({
                    variant: 'primary',
                    block: true,
                    onClick: () => void save(),
                    children: () => locale.t('admin.coins.adjust.save')
                })
            )
        );
    });
}

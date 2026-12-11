import { createMemo, createSignal, h, Show, componentScope } from 'azerothjs';

import type { MessageKey } from '../../../locales/en.ts';
import type { CoinOffer, CoinPreview } from '../../../shared/api/api.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { OverlayProps } from '../../../shared/stores/overlay.store.ts';
import Button from '../../../shared/ui/button.ts';
import Field from '../../../shared/ui/field.ts';
import Input from '../../../shared/ui/input.ts';
import Panel from '../../../shared/ui/panel.ts';
import SheetHeader from '../../../shared/ui/sheet-header.ts';
import { coinText, priceText } from '../lib/coins.ts';
import { useCoins, whyCoins } from '../stores/coins.store.ts';

/**
 * The step after tapping Buy on a pack: a code, when the buyer has one, or nothing when they
 * do not. A code is checked before the purchase goes on, and what it does — the extra coins,
 * the coins in all, or a free pack — is shown before the buyer continues. Closes with the code
 * to buy with, `undefined` to buy without one, or `null` to buy nothing.
 */
export default function CodeSheet(props: OverlayProps & { pack: CoinOffer['packs'][number] })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const coins = useCoins();
        const [typed, setTyped] = createSignal('');
        const [applied, setApplied] = createSignal<{ code: string; preview: CoinPreview } | null>(null);
        const [checking, setChecking] = createSignal(false);
        const [said, setSaid] = createSignal<MessageKey | null>(null);

        const code = createMemo(() => typed().trim());
        const shown = createMemo(() => applied());
        const free = createMemo(() => shown()?.preview.free === true);
        const total = createMemo(() => shown() === null ? props.pack.total : shown()!.preview.total);
        const outcome = createMemo(() =>
        {
            const done = shown();

            if (done === null)
            {
                return null;
            }

            return done.preview.free
                ? locale.t('coins.code.free', { total: coinText(done.preview.total, locale) })
                : locale.t('coins.code.applied', { percent: locale.n(done.preview.percent), total: coinText(done.preview.total, locale), price: priceText(props.pack.price, locale) });
        });

        const typedCode = (value: string) =>
        {
            setTyped.set(value);
            setApplied.set(null);
            setSaid.set(null);
        };

        const check = async () =>
        {
            const value = code();

            if (value === '' || checking())
            {
                return;
            }

            setChecking.set(true);
            setSaid.set(null);

            try
            {
                setApplied.set({ code: value, preview: await coins.previewPack(props.pack.sku, value) });
            }
            catch (error)
            {
                setApplied.set(null);
                setSaid.set(whyCoins(error));
            }
            finally
            {
                setChecking.set(false);
            }
        };

        const go = () =>
        {
            const done = shown();
            props.close(done === null ? undefined : done.code);
        };

        return h('div', { class: 'flex flex-col gap-5 p-5' },
            SheetHeader({
                get title() { return locale.t('coins.code.title'); },
                get lead() { return locale.t('coins.code.lead'); },
                onClose: () => props.close(null)
            }),
            Panel({
                tone: 'sunk',
                stack: 'sm',
                children: () => [
                    h('p', { class: 'text-ui-sm text-muted' },
                        () => locale.t('coins.code.pack', { total: coinText(total(), locale), price: priceText(props.pack.price, locale) })),
                    Show({
                        get when() { return outcome() !== null; },
                        children: () => h('p', { class: 'text-ui-sm font-semibold text-accent' }, () => outcome() ?? '')
                    })
                ]
            }),
            Field({
                id: 'coins-code',
                get label() { return locale.t('coins.code.label'); },
                get hint() { return locale.t('coins.code.hint'); },
                get error() { return said() === null ? null : locale.t(said()!); },
                children: () => Input({
                    id: 'coins-code',
                    get value() { return typed(); },
                    get invalid() { return said() !== null; },
                    get describedBy() { return said() !== null ? 'coins-code-error' : 'coins-code-hint'; },
                    get onInput() { return typedCode; },
                    get onEnter() { return check; },
                    enterkeyhint: 'go',
                    autocomplete: 'off'
                })
            }),
            Button({
                variant: 'outline',
                block: true,
                get loading() { return checking(); },
                get disabled() { return code() === ''; },
                onClick: () => void check(),
                children: () => locale.t('coins.code.apply')
            }),
            h('div', { class: 'flex flex-col gap-2 sm:flex-row-reverse' },
                Button({
                    variant: 'primary',
                    block: true,
                    onClick: () => go(),
                    children: () => shown() === null
                        ? locale.t('coins.code.continuePlain')
                        : free() ? locale.t('coins.code.continueFree') : locale.t('coins.code.continue')
                }),
                Button({
                    variant: 'secondary',
                    block: true,
                    onClick: () => props.close(null),
                    children: () => locale.t('common.cancel')
                })
            )
        );
    });
}

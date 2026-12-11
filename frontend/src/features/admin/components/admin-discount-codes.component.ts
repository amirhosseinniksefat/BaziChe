import { createMemo, createResource, createSignal, h, For, Show, componentScope } from 'azerothjs';

import { isDiscountCode } from '../../../../../backend/src/contract.ts';
import { client } from '../../../shared/api/api.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import Button from '../../../shared/ui/button.ts';
import ErrorState from '../../../shared/ui/error-state.ts';
import Field from '../../../shared/ui/field.ts';
import Input from '../../../shared/ui/input.ts';
import Skeleton from '../../../shared/ui/skeleton.ts';
import { whyStaffRefused } from '../lib/staff-words.ts';
import ReasonSheet from './reason-sheet.component.ts';

/**
 * The discount codes for the coin packs: the list, a form to make one, and a switch to turn
 * one off without deleting it. A code's percent is the extra coins a pack gives, and 100% is
 * a free pack. Making or switching a code asks for a reason on the confirm step, so the log
 * always carries who did it and why.
 */
export default function AdminDiscountCodes()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const overlay = useOverlay();
        const read = createResource(() => client.admin.discountCodes(), { name: 'admin.codes' });
        const [code, setCode] = createSignal('');
        const [percent, setPercent] = createSignal('');
        const [maxUses, setMaxUses] = createSignal('');
        const [expires, setExpires] = createSignal('');
        const [codeTold, setCodeTold] = createSignal(null as string | null);
        const [percentTold, setPercentTold] = createSignal(null as string | null);
        const [maxTold, setMaxTold] = createSignal(null as string | null);

        const held = createMemo(() => read.data() ?? null);
        const waiting = createMemo(() => held() === null && read.error() === null);
        const failed = createMemo(() => held() === null && read.error() !== null);
        const codes = createMemo(() => held()?.codes ?? []);

        const create = async () =>
        {
            const named = code().trim().toUpperCase();
            const share = Number(percent().trim());
            const uses = maxUses().trim() === '' ? undefined : Number(maxUses().trim());

            setCodeTold.set(!isDiscountCode(named) ? locale.t('admin.codes.badCode') : null);
            setPercentTold.set(!Number.isInteger(share) || share < 1 || share > 100 ? locale.t('admin.codes.badPercent') : null);
            setMaxTold.set(uses !== undefined && (!Number.isInteger(uses) || uses < 1) ? locale.t('admin.codes.badUses') : null);

            if (!isDiscountCode(named) || !Number.isInteger(share) || share < 1 || share > 100
                || (uses !== undefined && (!Number.isInteger(uses) || uses < 1)))
            {
                return;
            }

            const reason = await overlay.open(ReasonSheet, {
                title: locale.t('admin.codes.ask', { code: named, percent: locale.n(share) }),
                confirm: locale.t('admin.codes.create')
            }, { label: locale.t('admin.codes.title') }).closed;

            if (typeof reason !== 'string')
            {
                return;
            }

            try
            {
                await client.admin.createDiscountCode({
                    input: {
                        code: named,
                        percent: share,
                        ...(uses === undefined ? {} : { maxUses: uses }),
                        ...(expires() === '' ? {} : { expiresAt: expires() }),
                        reason
                    }
                });
                setCode.set('');
                setPercent.set('');
                setMaxUses.set('');
                setExpires.set('');
                useToasts().show({ kind: 'success', text: locale.t('admin.codes.created', { code: named }) });
                await read.refetch();
            }
            catch (error)
            {
                useToasts().show({ kind: 'warning', text: locale.t(whyStaffRefused(error)), dedupe: 'admin-codes-create' });
            }
        };

        const flip = async (id: string, active: boolean, name: string) =>
        {
            const reason = await overlay.open(ReasonSheet, {
                title: locale.t(active ? 'admin.codes.askOn' : 'admin.codes.askOff', { code: name }),
                confirm: locale.t(active ? 'admin.codes.on' : 'admin.codes.off')
            }, { label: locale.t('admin.codes.title') }).closed;

            if (typeof reason !== 'string')
            {
                return;
            }

            try
            {
                await client.admin.setDiscountCode({ params: { id }, input: { active, reason } });
                useToasts().show({ kind: 'success', text: locale.t(active ? 'admin.codes.onDone' : 'admin.codes.offDone', { code: name }) });
                await read.refetch();
            }
            catch (error)
            {
                useToasts().show({ kind: 'warning', text: locale.t(whyStaffRefused(error)), dedupe: 'admin-codes-set' });
            }
        };

        return h('section', { class: 'flex flex-col gap-4', 'aria-labelledby': 'admin-codes' },
            h('div', { class: 'flex flex-col gap-1' },
                h('h2', { id: 'admin-codes', class: 'title text-ui-2xl text-text' }, () => locale.t('admin.codes.title')),
                h('p', { class: 'text-ui-md text-muted' }, () => locale.t('admin.codes.lead'))
            ),
            Show({ get when() { return waiting(); }, children: () => Skeleton({ get lines() { return 3; } }) }),
            Show({
                get when() { return failed(); },
                children: () => ErrorState({ get error() { return read.error(); }, compact: true, onRetry: () => void read.refetch() })
            }),
            Show({
                get when() { return held() !== null; },
                children: () => h('div', { class: 'flex flex-col gap-3 rounded-panel border border-line bg-field p-4' },
                    h('div', { class: 'grid gap-3 sm:grid-cols-2' },
                        Field({
                            id: 'admin-code-name',
                            get label() { return locale.t('admin.codes.code'); },
                            get hint() { return locale.t('admin.codes.codeHint'); },
                            get error() { return codeTold(); },
                            children: () => Input({
                                id: 'admin-code-name',
                                get value() { return code(); },
                                autocomplete: 'off',
                                get invalid() { return codeTold() !== null; },
                                get describedBy() { return codeTold() !== null ? 'admin-code-name-error' : 'admin-code-name-hint'; },
                                onInput: (value) =>
                                {
                                    setCode.set(value);
                                    setCodeTold.set(null);
                                },
                                get onEnter() { return create; }
                            })
                        }),
                        Field({
                            id: 'admin-code-percent',
                            get label() { return locale.t('admin.codes.percent'); },
                            get error() { return percentTold(); },
                            children: () => Input({
                                id: 'admin-code-percent',
                                get value() { return percent(); },
                                inputmode: 'numeric',
                                autocomplete: 'off',
                                get invalid() { return percentTold() !== null; },
                                get describedBy() { return percentTold() !== null ? 'admin-code-percent-error' : undefined; },
                                onInput: (value) =>
                                {
                                    setPercent.set(value);
                                    setPercentTold.set(null);
                                },
                                get onEnter() { return create; }
                            })
                        }),
                        Field({
                            id: 'admin-code-uses',
                            get label() { return locale.t('admin.codes.maxUses'); },
                            get hint() { return locale.t('admin.codes.maxUsesHint'); },
                            get error() { return maxTold(); },
                            children: () => Input({
                                id: 'admin-code-uses',
                                get value() { return maxUses(); },
                                inputmode: 'numeric',
                                autocomplete: 'off',
                                get invalid() { return maxTold() !== null; },
                                get describedBy() { return maxTold() !== null ? 'admin-code-uses-error' : 'admin-code-uses-hint'; },
                                onInput: (value) =>
                                {
                                    setMaxUses.set(value);
                                    setMaxTold.set(null);
                                },
                                get onEnter() { return create; }
                            })
                        }),
                        Field({
                            id: 'admin-code-expires',
                            get label() { return locale.t('admin.codes.expiresAt'); },
                            get hint() { return locale.t('admin.codes.expiresHint'); },
                            children: () => Input({
                                id: 'admin-code-expires',
                                type: 'date',
                                get value() { return expires(); },
                                autocomplete: 'off',
                                get describedBy() { return 'admin-code-expires-hint'; },
                                onInput: (value) => setExpires.set(value),
                                get onEnter() { return create; }
                            })
                        })
                    ),
                    Button({
                        variant: 'primary',
                        block: true,
                        onClick: () => void create(),
                        children: () => locale.t('admin.codes.create')
                    }),
                    Show({
                        get when() { return codes().length === 0; },
                        children: () => h('p', { class: 'text-ui-sm text-muted' }, () => locale.t('admin.codes.empty'))
                    }),
                    h('ul', { class: 'flex flex-col gap-0.5' },
                        For({
                            get each() { return codes(); },
                            key: (one) => one.id,
                            children: (one) =>
                            {
                                const item = one();
                                return h('li', { class: 'flex min-h-12 items-center gap-3 rounded-tile px-2 py-2', 'data-code': item.code },
                                    h('span', { class: 'flex min-w-0 flex-1 flex-col' },
                                        h('span', { class: 'truncate text-ui-base font-semibold text-text' }, () => item.code),
                                        h('span', { class: 'text-ui-xs text-faint' },
                                            () => [
                                                item.maxUses === undefined
                                                    ? locale.t('admin.codes.usedOpen', { percent: locale.n(item.percent), used: locale.n(item.used) })
                                                    : locale.t('admin.codes.usedOf', { percent: locale.n(item.percent), used: locale.n(item.used), max: locale.n(item.maxUses) }),
                                                item.expiresAt === undefined
                                                    ? locale.t('admin.codes.never')
                                                    : locale.t('admin.codes.expires', { at: locale.date(Date.parse(item.expiresAt), { dateStyle: 'medium' }) })
                                            ].join(' · ')
                                        )
                                    ),
                                    Show({
                                        get when() { return !item.active; },
                                        children: () => h('span', { class: 'shrink-0 rounded-full border border-line px-2 py-0.5 text-ui-xs text-muted' },
                                            () => locale.t('admin.codes.inactive'))
                                    }),
                                Button({
                                    variant: item.active ? 'destructive-ghost' : 'outline',
                                    size: 'sm',
                                    onClick: () => void flip(item.id, !item.active, item.code),
                                    children: () => item.active ? locale.t('admin.codes.off') : locale.t('admin.codes.on')
                                })
                            );
                        }
                    })
                    )
                )
            })
        );
    });
}

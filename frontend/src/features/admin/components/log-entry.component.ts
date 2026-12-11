import { Link, createMemo, h, Show, componentScope } from 'azerothjs';

import type { ActionKind } from '../../../../../backend/src/contract.ts';
import Icon from '../../../shared/icons/icon.component.ts';
import type { IconName } from '../../../shared/icons/all.ts';
import { logParts, ROLE_WORDS, type LogRow } from '../lib/staff-words.ts';
import '../../../locales/shop-catalogue.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import Said from './said.component.ts';
import When from '../../../shared/ui/when.ts';

const MARKS: Record<ActionKind, { icon: IconName; tone: string }> = {
    grant: { icon: 'shield', tone: 'bg-accent/15 text-accent' },
    change: { icon: 'shield', tone: 'bg-accent/15 text-accent' },
    revoke: { icon: 'shield', tone: 'bg-raised text-muted' },
    note: { icon: 'edit', tone: 'bg-accent/15 text-accent' },
    suspend: { icon: 'block', tone: 'bg-danger/15 text-danger' },
    lift: { icon: 'check-circle', tone: 'bg-live/15 text-live' },
    expire: { icon: 'clock', tone: 'bg-raised text-muted' },
    clear: { icon: 'trash', tone: 'bg-danger/15 text-danger' },
    'sign-out': { icon: 'sign-out', tone: 'bg-gold/15 text-gold' },
    support: { icon: 'chats', tone: 'bg-accent/15 text-accent' },
    report: { icon: 'flag', tone: 'bg-gold/15 text-gold' },
    game: { icon: 'games', tone: 'bg-accent/15 text-accent' },
    void: { icon: 'close', tone: 'bg-danger/15 text-danger' },
    close: { icon: 'lock', tone: 'bg-gold/15 text-gold' },
    minor: { icon: 'calendar', tone: 'bg-gold/15 text-gold' },
    notice: { icon: 'megaphone', tone: 'bg-accent/15 text-accent' },
    check: { icon: 'wallet', tone: 'bg-gold/15 text-gold' },
    'shop-item': { icon: 'bag', tone: 'bg-accent/15 text-accent' },
    'shop-feature': { icon: 'star', tone: 'bg-gold/15 text-gold' },
    'shop-grant': { icon: 'gift', tone: 'bg-live/15 text-live' },
    'shop-revoke': { icon: 'gift', tone: 'bg-danger/15 text-danger' },
    'shop-refund': { icon: 'coins', tone: 'bg-gold/15 text-gold' },
    season: { icon: 'trophy', tone: 'bg-accent/15 text-accent' },
    rate: { icon: 'coins', tone: 'bg-gold/15 text-gold' },
    'coins-adjust': { icon: 'coins', tone: 'bg-gold/15 text-gold' },
    'discount-code': { icon: 'sparkles', tone: 'bg-accent/15 text-accent' },
    'system-players': { icon: 'games', tone: 'bg-raised text-muted' }
};

export default function LogEntry(props: { row: LogRow; report?: string })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const parts = createMemo(() => logParts(props.row, locale));
        const mark = createMemo(() => MARKS[props.row.kind]);
        const role = createMemo(() => props.row.staffRole === undefined ? '' : locale.t(ROLE_WORDS[props.row.staffRole]));
        const reasoned = createMemo(() => props.row.kind !== 'expire');
        const reason = createMemo(() => props.row.reason);
        const was = createMemo(() => props.row.kind === 'clear'
            ? props.row.details.from ?? ''
            : (props.row.kind === 'notice' ? locale.text({ en: props.row.details.en ?? '', fa: props.row.details.fa ?? '' }) : ''));
        const recalled = createMemo(() => was() !== '');
        const opened = createMemo(() => props.row.kind === 'report' ? props.row.details.report ?? '' : '');
        const opens = createMemo(() =>
        {
            const openedNow = opened();
            return openedNow !== '' && openedNow !== props.report;
        });

        return h('div', { class: 'flex gap-3 px-4 py-3' },
            h('span',
                {
                    'aria-hidden': 'true',
                    class: () => `mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${ mark().tone }`,
                    'data-mark': () => props.row.kind
                },
                Icon({ get name() { return mark().icon; }, get size() { return 16; } })
            ),
            h('div', { class: 'flex min-w-0 flex-1 flex-col gap-1.5' },
                h('p', { class: 'text-ui-sm font-semibold text-text', 'data-line': true },
                    Said({ get parts() { return parts(); } })
                ),
                Show({
                    get when() { return reasoned(); },
                    children: () => h('p',
                        {
                            class: 'border-s-2 border-line-strong ps-3 text-ui-sm text-muted',
                            dir: 'auto',
                            'data-reason': true
                        },
                        () => reason()
                    )
                }),
                h('p', { class: 'text-ui-xs text-faint', 'data-was': true, hidden: () => !recalled() },
                    h('span', {}, () => locale.t('admin.log.was')),
                    ' ',
                    h('span', { class: 'text-muted', dir: 'auto' }, () => was())
                ),
                h('p', { class: 'facts text-ui-xs text-faint' },
                    When({ get at() { return props.row.at; } }),
                    h('span', { class: 'empty:hidden' }, () => role()),
                    Show({
                        get when() { return opens(); },
                        children: () => Link({
                            to: () => `/admin/reports/${ encodeURIComponent(opened()) }`,
                            class: 'font-semibold text-accent hover:underline coarse:inline-flex coarse:min-h-11 coarse:items-center',
                            'data-open-report': true,
                            children: () => locale.t('admin.log.openReport')
                        })
                    })
                )
            )
        );
    });
}

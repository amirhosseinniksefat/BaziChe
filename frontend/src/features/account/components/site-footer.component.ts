import { createMemo, h, For, componentScope } from 'azerothjs';

import { NURA_CHAIN } from '../../wallet/data/chain.ts';
import { GAMES } from '../../../shared/data/games.ts';
import type { MessageKey } from '../../../locales/en.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import BrandLogo from '../../../shared/ui/brand-logo.ts';
import BrandMark from '../../../shared/ui/brand-mark.ts';

const REPO = 'https://github.com/NuraChain/BaziChe';

/** Where the sentence naming the framework puts its link: a character no translation types. */
const NAMED = '';

interface FooterLink
{
    key: MessageKey;
    href: string;
}

/** The columns as one list, so the markup has one row however many links there are. */
const COLUMNS: { title: MessageKey; links: FooterLink[] }[] = [
    {
        title: 'footer.play',
        links: [
            { key: 'nav.start', href: '/' },
            { key: 'nav.games', href: '/app/games' },
            { key: 'footer.compete', href: '/app/leaderboard' }
        ]
    },
    {
        title: 'nav.games',
        links: GAMES.map((game): FooterLink => ({ key: `games.${ game.id }.name`, href: `/app/games/${ game.slug }` }))
    },
    {
        title: 'footer.source',
        links: [
            { key: 'footer.code', href: REPO },
            { key: 'footer.selfHost', href: `${ REPO }/blob/main/docs/operations/self-hosting.md` },
            { key: 'footer.contribute', href: `${ REPO }/blob/main/.github/CONTRIBUTING.md` },
            { key: 'footer.security', href: `${ REPO }/security/policy` },
            { key: 'footer.license', href: `${ REPO }/blob/main/LICENSE` }
        ]
    },
    {
        title: 'footer.chain',
        links: [
            { key: 'footer.chainSite', href: NURA_CHAIN.site },
            { key: 'footer.explorer', href: NURA_CHAIN.explorerUrls[0] },
            { key: 'footer.chainCode', href: 'https://github.com/NuraChain' }
        ]
    }
];

/** Where the brand can be followed, each drawn from its mark in `public/brand-marks.svg`, which no script carries. */
const ELSEWHERE: { key: MessageKey; href: string; mark: string }[] = [
    { key: 'footer.onGitHub', href: REPO, mark: 'github' },
    { key: 'footer.onTelegram', href: 'https://t.me/bazichecom', mark: 'telegram' },
    { key: 'footer.onDiscord', href: 'https://discord.gg/H2jTm7F2gK', mark: 'discord' },
    { key: 'footer.onX', href: 'https://x.com/nurachainnet', mark: 'x' }
];

/**
 * The foot of every public page: the brand and its line with where it can be followed, the ways round
 * the product, its games, its source and the chain it runs on, then the year and the framework it is
 * built with. Links only, so it reads the same with no script at all.
 */
export default function SiteFooter()
{
    return componentScope(() =>
    {
        const locale = useLocale();

        const year = new Date().getFullYear();
        const built = createMemo(() => locale.t('footer.builtWith', { name: NAMED }).split(NAMED));

        return h('footer', { class: 'relative z-10 border-t border-line bg-void', 'data-site-footer': true },
            h('div', { class: 'page-pad safe-b mx-auto flex max-w-7xl flex-col gap-10 pt-12 pb-2' },
                h('div', { class: 'grid gap-10 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:gap-16' },
                    h('div', { class: 'flex flex-col items-start gap-3' },
                        h('a',
                            {
                                href: '/',
                                class: 'flex min-h-11 items-center gap-2.5 rounded-control',
                                'aria-label': () => locale.t('brand.name')
                            },
                            BrandLogo({ size: 'md' }),
                            BrandMark({ class: 'text-ui-lg text-text' })
                        ),
                        h('p', { class: 'text-ui-sm text-muted' },
                            () => locale.t('brand.tagLead'),
                            ' ',
                            () => locale.t('brand.tagAccent')
                        ),
                        h('ul', { class: 'mt-1 flex gap-2', 'aria-label': () => locale.t('footer.follow') },
                            For({
                                get each() { return ELSEWHERE; },
                                key: (one) => one.href,
                                children: (one) => h('li', {},
                                    h('a',
                                        {
                                            class: 'flex size-11 items-center justify-center rounded-control border border-line bg-field text-muted transition-colors duration-150 hover:border-line-strong hover:text-text',
                                            href: () => one().href,
                                            'aria-label': () => locale.t(one().key, { name: locale.t('brand.name') }),
                                            'data-elsewhere': () => one().href
                                        },
                                        h('svg',
                                            {
                                                viewBox: '0 0 24 24',
                                                width: '18',
                                                height: '18',
                                                fill: 'currentColor',
                                                'aria-hidden': 'true'
                                            },
                                            h('use', { href: () => `/brand-marks.svg#${ one().mark }` })
                                        )
                                    )
                                )
                            })
                        )
                    ),
                    h('nav',
                        {
                            class: 'grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-4',
                            'aria-label': () => locale.t('footer.nav')
                        },
                        For({
                            get each() { return COLUMNS; },
                            key: (column) => column.title,
                            children: (column) => h('div', { class: 'flex min-w-0 flex-col gap-1' },
                                h('h2', { class: 'label text-ui-sm text-text' }, () => locale.t(column().title)),
                                h('ul', { class: 'flex flex-col' },
                                    For({
                                        get each() { return column().links; },
                                        key: (link) => link.href,
                                        children: (link) => h('li', {},
                                            h('a',
                                                {
                                                    class: 'inline-flex min-h-11 items-center text-ui-sm text-muted transition-colors duration-150 hover:text-text fine:min-h-10',
                                                    href: () => link().href
                                                },
                                                () => locale.t(link().key)
                                            )
                                        )
                                    })
                                )
                            )
                        })
                    )
                ),
                h('div',
                    {
                        class: 'flex flex-col gap-x-6 border-t border-line pt-2 sm:flex-row sm:items-center sm:justify-between'
                    },
                    h('p', { class: 'py-3 text-ui-sm text-faint', 'data-rights': true },
                        ' © ',
                        h('span', { class: 'tally' }, () => locale.n(year, { useGrouping: false })),
                        ' ',
                        () => locale.t('brand.name'),
                        '. ',
                        () => locale.t('footer.rights')
                    ),
                    h('p', { class: 'text-ui-sm text-faint', 'data-built-with': true },
                        () => built()[0],
                        h('a',
                            {
                                href: 'https://github.com/AzerothJS/AzerothJS',
                                class: 'inline-flex min-h-11 items-center font-semibold text-muted transition-colors duration-150 hover:text-accent',
                                dir: 'ltr'
                            },
                            'AzerothJS'
                        ),
                        () => built()[1]
                    )
                )
            )
        );
    });
}

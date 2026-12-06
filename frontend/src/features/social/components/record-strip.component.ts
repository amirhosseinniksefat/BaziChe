import { createMemo, h, Show, For, componentScope } from 'azerothjs';

import Panel from '../../../shared/ui/panel.ts';
import { useCatalogue } from '../../games/stores/catalogue.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { PlayerRecord } from '../../../shared/api/api.ts';

/**
 * A person's record at one game, and every figure on it is something that happened.
 *
 * A component of this name existed before and was deleted with the rest of the invented profile:
 * it read `stats`, which `buildPerson` produced from a seeded RNG and `blank()` handed to every
 * real account as four zeroes. This one reads `player_stats`, where a number moves only when a
 * match this server arbitrated ended - so a win rate is a count of wins over a count of games, and
 * a rating is the sum of what happened at the tables that moved it.
 *
 * **A win rate is not shown until there is a game to divide by.** Nought out of nought is not zero
 * percent, it is a question nobody has answered, and printing 0% against a brand-new account is
 * the same untruth the seeded version told with more decimal places.
 *
 * **The tallies are the engine's words and this file holds the labels for the ones it knows.** It
 * was one sentence, `{captures} captured · {home} home · {rolls} rolls`, which is ludo's record on a
 * component every game's record uses. A counter with no label here renders as NOTHING rather than
 * as its own key - an old client meeting a newer server is a designed state, not a reason to print
 * an internal identifier onto somebody's profile, which is the rule `lib/lines.ts` already follows
 * for a line key.
 */

const WIN_RATE_NEEDS = 1;

/** One number with its label: a small card of its own on a phone, a plain cell in a row on a wider screen. */
const STAT = 'min-w-0 rounded-tile border border-line bg-field px-3 py-2 sm:rounded-none sm:border-0 sm:bg-transparent sm:p-0';

const TALLY_LABELS: Record<string, 'record.tally.rolls' | 'record.tally.captures' | 'record.tally.home'> = {
    rolls: 'record.tally.rolls',
    captures: 'record.tally.captures',
    home: 'record.tally.home'
};

export default function RecordStrip(props: { record: PlayerRecord })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const catalogue = useCatalogue();
        const game = createMemo(() => catalogue.byId(props.record.game as never));
        const drew = createMemo(() => props.record.drawn > 0);
        const draws = createMemo(() => locale.n(props.record.drawn));
        const rate = createMemo(() => props.record.played < WIN_RATE_NEEDS
            ? null
            : Math.round((props.record.won / props.record.played) * 100));
        const counted = createMemo(() => Object.entries(props.record.tallies)
            .flatMap(([name, count]) =>
            {
                const label = TALLY_LABELS[name];

                return label === undefined || count <= 0 ? [] : [{ name, count, label }];
            })
            .sort((a, b) => a.name.localeCompare(b.name)));

        return Panel({
            pad: 'md',
            stack: 'sm',
            children: () => [
                h('div', { class: 'flex items-baseline justify-between gap-3' },
                    h('h3', { class: 'min-w-0 truncate text-ui-base font-semibold text-text' },
                        () => locale.t(game().nameKey)
                    ),
                    h('p', { class: 'flex shrink-0 items-baseline gap-1.5' },
                        h('span', { class: 'tally text-ui-xl font-bold text-text' },
                            () => locale.n(props.record.rating)
                        ),
                        h('span', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.rating'))
                    )
                ),
                h('dl', { class: 'grid grid-cols-2 gap-2 @xs:grid-cols-3 sm:gap-x-4 sm:gap-y-2' },
                    h('div', { class: STAT },
                        h('dt', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.played')),
                        h('dd', { class: 'tally text-ui-md font-semibold text-text' },
                            () => locale.n(props.record.played)
                        )
                    ),
                    h('div', { class: STAT },
                        h('dt', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.won')),
                        h('dd', { class: 'tally text-ui-md font-semibold text-text' }, () => locale.n(props.record.won))
                    ),
                    Show({
                        get when() { return drew(); },
                        children: () => h('div', { class: STAT },
                            h('dt', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.drawn')),
                            h('dd', { class: 'tally text-ui-md font-semibold text-text' }, () => draws())
                        )
                    }),
                    Show({
                        get when() { return rate() !== null; },
                        children: () => h('div', { class: STAT },
                            h('dt', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.winRate')),
                            h('dd', { class: 'text-ui-md font-semibold text-text' },
                                () => locale.t('record.percent', { value: locale.n(rate()!) })
                            )
                        )
                    }),
                    h('div', { class: STAT },
                        h('dt', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.streak')),
                        h('dd', { class: 'tally text-ui-md font-semibold text-text' },
                            () => locale.n(props.record.streak)
                        )
                    ),
                    h('div', { class: STAT },
                        h('dt', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.best')),
                        h('dd', { class: 'tally text-ui-md font-semibold text-text' },
                            () => locale.n(props.record.bestStreak)
                        )
                    ),
                    h('div', { class: STAT },
                        h('dt', { class: 'text-ui-2xs text-faint' }, () => locale.t('record.peak')),
                        h('dd', { class: 'tally text-ui-md font-semibold text-text' },
                            () => locale.n(props.record.peak)
                        )
                    )
                ),
                Show({
                    get when() { return counted().length > 0; },
                    children: () => h('p', { class: 'tally flex flex-wrap items-center gap-x-1.5 gap-y-1 text-ui-2xs text-muted' },
                        For({
                            get each() { return counted(); },
                            key: (entry) => entry.name,
                            children: (entry, index) => h('span', { class: 'flex items-center gap-1.5' },
                                Show({
                                    get when() { return index() > 0; },
                                    children: () => h('span',
                                        { class: 'h-1 w-1 shrink-0 rounded-full bg-line-strong', 'aria-hidden': 'true' }
                                    )
                                }),
                                h('span', {}, () => locale.n(entry().count), ' ', () => locale.t(entry().label))
                            )
                        })
                    )
                })
            ]
        });
    });
}

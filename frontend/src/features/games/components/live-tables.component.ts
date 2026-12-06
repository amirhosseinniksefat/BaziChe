import { createEffect, createMemo, For, Show, componentScope } from 'azerothjs';

import CardRail from '../../../shared/ui/card-rail.ts';
import LiveCard from '../../../shared/ui/live-card.ts';
import { gameIcon } from './art.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLobby } from '../stores/lobby.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { usePeople } from '../../social/stores/people.store.ts';
import type { GameId } from '../../../shared/data/games.ts';

/**
 * The tables the reader is sitting at, as a row of cards under the games page's tally: the games
 * they are playing and the tables they are waiting at, each a way back to it. Someone who left a
 * game for the games page finds it again here, with whose turn it is.
 *
 * Nothing at all while they sit nowhere: no heading over an empty row and no placeholder.
 *
 * The list is the lobby's own (`seated`, the server's tables this account sits at), which the lobby
 * keeps current, so this asks nothing of its own.
 */
export default function LiveTables()
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const people = usePeople();
        const catalogue = useCatalogue();
        const lobby = useLobby();

        // The games first, the one waiting on the reader first of all; then the tables still filling.
        const rows = createMemo(() => [...lobby.seated()].sort((a, b) => rank(a) - rank(b)));
        const handlesOf = (row: ReturnType<typeof rows>[number]) => row.chairs.flatMap((chair) => chair.who === undefined ? [] : [chair.who]);

        createEffect(() =>
        {
            const handles = rows().flatMap(handlesOf);

            if (handles.length > 0)
            {
                void people.want(handles);
            }
        });

        return Show({
            get when() { return rows().length > 0; },
            children: () => CardRail({
                id: 'games-mine',
                get title() { return locale.t('games.mine.title'); },
                children: For({
                    get each() { return rows(); },
                    key: (row) => row.id,
                    children: (row) => LiveCard({
                        get to() { return `/app/play/${ row().id }`; },
                        get picture() { return gameIcon(row().game as GameId); },
                        get title() { return row().name ?? locale.t(catalogue.byId(row().game as GameId).nameKey); },
                        get detail()
                        {
                            if (row().matchId !== undefined)
                            {
                                return locale.t(row().yourTurn === true ? 'games.mine.yourTurn' : 'games.mine.playing');
                            }

                            return locale.plural('play.lobby.emptySeats', row().seats - row().taken);
                        },
                        get people() { return handlesOf(row()).map((handle) => people.byHandle(handle)).filter((one) => one !== null); },
                        get total() { return row().taken; },
                        get who() { return `${ locale.n(row().taken) } / ${ locale.n(row().seats) } ${ locale.plural('watch.players', row().seats) }`; },
                        get action() { return locale.t('games.mine.back'); }
                    })
                })
            })
        });
    });
}

/** Where a table sits in the row: a game waiting on the reader, then the other games, then the tables still filling. */
function rank(table: { matchId?: string; yourTurn?: boolean }): number
{
    if (table.matchId === undefined)
    {
        return 2;
    }

    return table.yourTurn === true ? 0 : 1;
}

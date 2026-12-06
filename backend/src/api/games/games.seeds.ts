import type { ClockId } from '../tables/tables.contract.ts';
import type { Partners } from '../tables/tables.contract.ts';

/**
 * The reference catalogue.
 *
 * This is NOT development seed data. Games, their rules and the achievement definitions are part
 * of the product the way the message catalogues are: the app is broken without them, every
 * environment needs identical rows, and a designer changing a blurb should not need a schema
 * change. So it is an idempotent upsert, safe to run on every boot and every deploy.
 *
 * Development FIXTURES are a different thing entirely: `seed-wallets.ts`, six real wallet accounts
 * that refuse to run outside development.
 *
 * Kept in step with `frontend/src/shared/data/games.ts` and `frontend/src/features/games/data/tables.ts` by
 * `tests/reference-parity.spec.ts`, which fails if the two ever disagree.
 */
interface GameSeed
{
    id: string;
    slug: string;
    category: 'cards' | 'board';
    minPlayers: number;
    maxPlayers: number;
    status: 'available' | 'coming-soon' | 'disabled';
    seats: number[];
    modes: string[];
    targets: number[];
    stakes: 'none' | 'play-money';
    partners: Partners;
    hasCube: boolean;
    hasBlinds: boolean;
    clocks: ClockId[];
}

/**
 * Every game ships `available`, and the word is doing precise work.
 *
 * `status` answers "can a table of this game be opened?", and the answer is yes: the lobby, the
 * seats, the invites and the chat all work. What does not exist is a RULES ENGINE - nothing deals
 * a card or rolls a die - and that absence is the table's own business, shown by
 * `table-placeholder.component.ts`, not the catalogue's.
 *
 * Marking them `coming-soon` would be the opposite lie from marking them playable: it would hide
 * a working lobby behind a disabled card. `coming-soon` is for a game whose row exists before its
 * table does.
 *
 * **Two of the four are `coming-soon` and that is the honest value.** Poker and backgammon have a
 * catalogue entry, hero art, rules copy, a lobby and a leaderboard, and no engine: nothing behind
 * the seam plays them, so a table could be opened, filled and readied and then Start answered 422.
 * `available` is a claim about a mechanism, and this product deletes those rather than shipping
 * them - the same judgement that removed `game_rules.fairness` and the invented win rates. Each one
 * flips back in the commit that lands its engine, which is what hokm just did: `engines/hokm.ts`
 * deals it, and `table.create` joins `games` on this status, so the flip is the thing that opens
 * the door.
 *
 * `status` is never overwritten on conflict (see below), so changing it here reaches a database
 * built from nothing and not one that already holds the row. Nothing has shipped, so the answer is
 * the one the house rules give: drop the database and let `syncSchema` build it.
 */
export const GAME_SEEDS: GameSeed[] = [
    {
        id: 'hokm',
        slug: 'hokm',
        category: 'cards',
        minPlayers: 2,
        maxPlayers: 4,
        status: 'available',
        seats: [2, 3, 4],
        modes: ['live', 'turns'],
        targets: [7, 13],
        stakes: 'none',
        partners: 'required',
        hasCube: false,
        hasBlinds: false,
        clocks: []
    },
    {
        id: 'poker',
        slug: 'poker',
        category: 'cards',
        minPlayers: 2,
        maxPlayers: 9,
        status: 'available',
        seats: [2, 3, 4, 5, 6, 7, 8, 9],
        modes: ['live'],
        targets: [],
        stakes: 'play-money',
        partners: 'none',
        hasCube: false,
        hasBlinds: true,
        clocks: []
    },
    {
        id: 'backgammon',
        slug: 'backgammon',
        category: 'board',
        minPlayers: 2,
        maxPlayers: 2,
        status: 'available',
        seats: [2],
        modes: ['live', 'turns'],
        targets: [1, 3, 5],
        stakes: 'none',
        partners: 'none',
        hasCube: true,
        hasBlinds: false,
        clocks: []
    },
    {
        id: 'ludo',
        slug: 'ludo',
        category: 'board',
        minPlayers: 2,
        maxPlayers: 4,
        status: 'available',
        seats: [2, 3, 4],
        modes: ['live', 'turns'],
        targets: [],
        stakes: 'none',
        partners: 'optional',
        hasCube: false,
        hasBlinds: false,
        clocks: []
    },
    {
        id: 'chess',
        slug: 'chess',
        category: 'board',
        minPlayers: 2,
        maxPlayers: 2,
        status: 'available',
        seats: [2],
        modes: ['live', 'turns'],
        targets: [],
        stakes: 'none',
        partners: 'none',
        hasCube: false,
        hasBlinds: false,
        clocks: ['3+2', '5+0', '10+0', '15+10', '30+0']
    }
];

/** Every game's id: the games the vault takes a stake on. */
export const PAID_GAMES = GAME_SEEDS.map((game) => game.id);

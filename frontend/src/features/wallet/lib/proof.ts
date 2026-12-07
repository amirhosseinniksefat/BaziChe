import { backgammonEngine } from '../../../../../backend/src/contract.ts';
import { chessEngine } from '../../../../../backend/src/contract.ts';
import { hokmEngine } from '../../../../../backend/src/contract.ts';
import { ludoEngine } from '../../../../../backend/src/contract.ts';
import { pokerEngine } from '../../../../../backend/src/contract.ts';
import { OPENING, bytesOf, hexOf, seedOf, stakeDraws, stakeMatchId } from '../../../../../backend/src/contract.ts';
import type { Engine, ForfeitReason, Moment, TableConfig } from '../../../../../backend/src/contract.ts';
import type { MatchPlay, MatchProof } from '../../../shared/api/api.ts';
import { keccak, mac } from './fair.ts';

/**
 * What the checker says about one seat: who played it, the promise the server made for it
 * (the hash of its secret), and whether the secret it later revealed keeps that promise.
 * There is no signature to check any more: a coin stake is consented by the signed-in account
 * pressing ready, not by a wallet signing it.
 */
export interface SeatCheck
{
    seat: number;
    who: string;
    commit: string;
    kept: boolean;
}

export interface Wrong
{
    rev: number;
    said: string;
    drawn: string;
}

export interface Checked
{
    seed: string;
    seats: SeatCheck[];
    moves: number;
    total: number;
    wrong: Wrong | null;
}

const ENGINES = new Map<string, Engine>([ludoEngine, hokmEngine, backgammonEngine, pokerEngine, chessEngine].map((engine) => [engine.id, engine as Engine]));

const canonical = (value: unknown): unknown =>
{
    if (Array.isArray(value))
    {
        return value.map(canonical);
    }

    if (value !== null && typeof value === 'object')
    {
        const held = value as Record<string, unknown>;

        return Object.fromEntries(Object.keys(held).sort().map((key) => [key, canonical(held[key])]));
    }

    return value;
};

const spelt = (value: unknown) => JSON.stringify(canonical(JSON.parse(JSON.stringify(value) ?? 'null')));

const revOf = (state: unknown) => (state as { rev: number }).rev;

export function replay(proof: MatchProof, seed: Uint8Array)
{
    const total = proof.actions.length;
    const engine = ENGINES.get(proof.game);
    const [opening, ...rest] = proof.actions;
    const match = { id: proof.randomness.matchId, game: proof.game };
    const at = (rev: number) => stakeDraws(mac, seed, rev, match);
    const drawnAsRecorded = (action: MatchProof['actions'][number], roll: ReturnType<typeof at>) =>
        spelt(roll.audit()) === spelt(JSON.parse(action.randomness));

    if (engine === undefined || opening === undefined || opening.kind !== 'open' || opening.rev !== OPENING)
    {
        return { moves: 0, total, wrong: { rev: opening?.rev ?? OPENING, said: opening?.events ?? '', drawn: '' } };
    }

    const { config } = JSON.parse(opening.payload) as { config: TableConfig };
    const lead = at(OPENING);
    const made = engine.create(proof.seats, lead.draws, config);

    if (revOf(made.state) !== OPENING || spelt(made.events) !== spelt(JSON.parse(opening.events)) || !drawnAsRecorded(opening, lead))
    {
        return { moves: 0, total, wrong: { rev: OPENING, said: opening.events, drawn: JSON.stringify(made.events) } };
    }

    let state = made.state;
    let moves = 1;

    for (const action of rest)
    {
        const payload = JSON.parse(action.payload) as { verb?: string; moment?: Moment };
        const roll = at(action.rev);
        const asked = action.kind === 'forfeit'
            ? engine.forfeit(action.seat, payload.verb as ForfeitReason)
            : (payload.verb === 'auto'
                ? engine.autoplay(state, action.seat, roll.draws)
                : (payload.verb === 'resign' ? engine.concede?.(action.seat) ?? null : engine.parse(payload as MatchPlay, action.seat)));
        const outcome = asked === null ? null : engine.apply(state, asked, roll.draws, payload.moment);

        if (outcome === null || !outcome.ok || revOf(outcome.state) !== action.rev
            || spelt(outcome.events) !== spelt(JSON.parse(action.events)) || !drawnAsRecorded(action, roll))
        {
            return { moves, total, wrong: { rev: action.rev, said: action.events, drawn: outcome?.ok === true ? JSON.stringify(outcome.events) : '' } };
        }

        state = outcome.state;
        moves += 1;
    }

    const { lastRev, voided } = proof.randomness;
    const expected = lastRev - (voided ? 1 : 0);

    if (revOf(state) !== expected || (engine.finish(state) === null) !== voided)
    {
        return { moves, total, wrong: { rev: expected, said: String(expected), drawn: String(revOf(state)) } };
    }

    return { moves, total, wrong: null };
}

export function check(proof: MatchProof, matchId?: string): Checked
{
    const expected = stakeMatchId(keccak, proof.game, proof.players.map((seat) => ({ commitment: seat.commit, nonce: seat.nonce })));

    if (proof.randomness.matchId !== expected || (matchId !== undefined && expected !== matchId.toLowerCase()))
    {
        throw new Error('Randomness transcript belongs to a different match.');
    }

    // The seed is the revealed secrets alone, in seat order — no signatures any more.
    const seed = seedOf(keccak, proof.players.map((seat) => seat.secret), []);
    const seats = proof.players.map((seat) => ({
        seat: seat.seat,
        who: seat.who,
        commit: seat.commit,
        kept: hexOf(keccak(bytesOf(seat.secret))) === seat.commit.toLowerCase()
    }));

    return { seed: hexOf(seed), seats, ...replay(proof, seed) };
}

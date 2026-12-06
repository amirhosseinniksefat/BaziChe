import type { Infer } from '@azerothjs/schema';
import { tablePrivacy, tableLinkAudience, tableStatus, tableMoney, tableSeat, tableSummary, partyView, partyInvite, partyState } from './tables.schema.ts';
import type { StakeTerms } from '../vault/vault.contract.ts';
import type { QuickAsk } from './tables.quick.ts';
import type { VoiceScope } from './tables.voices.ts';

export type TablePrivacy = Infer<typeof tablePrivacy>;

export type TableLinkAudience = Infer<typeof tableLinkAudience>;

export type TableStatus = Infer<typeof tableStatus>;

export type TableMoney = Infer<typeof tableMoney>;

export type TableSeat = Infer<typeof tableSeat>;

export type TableSummary = Infer<typeof tableSummary>;

export type PartyView = Infer<typeof partyView>;

export type PartyInvite = Infer<typeof partyInvite>;

export type PartyState = Infer<typeof partyState>;

/**
 * Tables: seat containers, and nothing about playing.
 *
 * Every route names people by handle and the table by its uuid - except `byCode`, which is how a
 * link somebody pasted into a chat resolves. Every write answers with the table as it now stands.
 */
export interface TablePort
{
    quick(me: string, input: QuickAsk & { game: string; voice: VoiceScope; stake?: string; signature?: string }): Promise<TableSummary>;

    quickStake(me: string, game: string, stake: string): Promise<StakeTerms>;

    /** The tables this account is sitting at. */
    mine(me: string): Promise<TableSummary[]>;

    view(me: string, tableId: string, token?: string): Promise<TableSummary | null>;
    byCode(me: string, code: string): Promise<TableSummary | null>;

    /**
     * Opens a table.
     *
     * `privacy` and `roomId` are one decision and the service resolves it: a room makes the table
     * that room's, whatever privacy came with the request, and a `room` privacy with no room is
     * demoted to `invite` rather than written as a row `tables_room_is_private` refuses.
     */
    create(me: string, input: {
        game: string;
        seats: number;
        mode: 'live' | 'turns';
        privacy: TablePrivacy;
        linkAudience?: TableLinkAudience;
        target: number;
        cube: boolean;
        blinds: string;
        clock?: string;
        chat: boolean;
        voice: VoiceScope;
        teams: boolean;
        invitees: string[];
        roomId?: string;
        stake?: string;
    }): Promise<TableSummary>;

    /**
     * Sits down, or says there was no chair.
     *
     * `seat` absent means the table filled up first - an answer, not an error, because two people
     * reaching for the last chair is ordinary rather than exceptional.
     */
    claim(me: string, tableId: string, token?: string): Promise<{ table: TableSummary; seat: number | null }>;

    leave(me: string, tableId: string, forfeit: boolean): Promise<void>;
    setReady(me: string, tableId: string, ready: boolean, signature?: string): Promise<TableSummary>;

    stake(me: string, tableId: string): Promise<StakeTerms>;
    invite(me: string, tableId: string, handle: string): Promise<TableSummary>;
    remove(me: string, tableId: string, handle: string): Promise<TableSummary>;
    close(me: string, tableId: string): Promise<void>;

    /** The host fills every free chair with a system player, and the game starts. */
    fillAi(me: string, tableId: string): Promise<TableSummary>;
    setVoice(me: string, tableId: string, voice: VoiceScope): Promise<TableSummary>;
}

export interface PartyPort
{
    state(me: string): Promise<PartyState>;
    invite(me: string, handle: string, game: string): Promise<PartyState>;
    accept(me: string, partyId: string): Promise<PartyState>;
    decline(me: string, partyId: string): Promise<void>;
    leave(me: string, partyId: string): Promise<void>;
}

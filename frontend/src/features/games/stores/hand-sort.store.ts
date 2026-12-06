import { createSignal, createStore, type Getter } from 'azerothjs';

export interface HandSortApi
{
    /** Whether the hand on the table is shown in order. */
    sorted: Getter<boolean>;
    /** What sorting does at the table on screen now, or null while no hand can be sorted. */
    action: Getter<(() => void) | null>;
    set(sorted: boolean): void;
    offer(run: (() => void) | null): void;
}

/**
 * The hand's order, shared between the board that draws the hand and the table's menu that
 * switches it: the menu lives in the dock, which knows nothing of any board, so the board offers
 * the switch here while its hand can be sorted and takes it back when it cannot.
 */
export const useHandSort = createStore((): HandSortApi =>
{
    const [sorted, setSorted] = createSignal(false);
    const [action, setAction] = createSignal<(() => void) | null>(null);

    return {
        sorted,
        action,
        set: (next) => setSorted.set(next),
        offer: (run) => setAction.set(run)
    };
});

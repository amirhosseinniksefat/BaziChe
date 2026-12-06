import type { GameId } from '../../../shared/data/games.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import { useOverlay } from '../../../shared/stores/overlay.store.ts';
import { useToasts } from '../../../shared/stores/toasts.store.ts';
import { whyFailed } from '../../../shared/lib/failure.ts';

/** Opens the sheet that makes a table of `game`, loaded on first use like Quick play's. */
export function createTable(game: GameId)
{
    void import('../components/create-sheet.component.ts')
        .then((module) => useOverlay().open(module.default, { game }, { label: useLocale().t('create.title'), id: 'create-table' }))
        .catch((error: unknown) => useToasts().show({ kind: 'warning', text: useLocale().t(whyFailed(error)), dedupe: 'create-table' }));
}

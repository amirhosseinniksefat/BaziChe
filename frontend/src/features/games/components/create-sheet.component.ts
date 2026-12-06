import { useNavigate, createMemo, h, Show, componentScope } from 'azerothjs';

import SheetHeader from '../../../shared/ui/sheet-header.ts';
import CreateGameForm from './create-game-form.component.ts';
import { useCatalogue } from '../stores/catalogue.store.ts';
import { useLocale } from '../../../shared/i18n/locale.store.ts';
import type { GameId } from '../../../shared/data/games.ts';
import type { OverlayProps } from '../../../shared/stores/overlay.store.ts';

/**
 * Making a table of one game, as a sheet over the page it was asked from, the way Quick play is:
 * the reader stays where they were until the table exists, and then goes to it.
 */
export default function CreateSheet(props: OverlayProps & { game: GameId })
{
    return componentScope(() =>
    {
        const locale = useLocale();
        const catalogue = useCatalogue();
        const { navigate } = useNavigate();
        const game = createMemo(() => catalogue.games.find((entry) => entry.id === props.game) ?? null);

        return h('div', { class: 'flex flex-col gap-5 p-5' },
            SheetHeader({
                get title() { return locale.t('create.title'); },
                get accent() { const gameNow = game(); return gameNow === null ? undefined : locale.t(gameNow.nameKey); },
                onClose: () => props.close(false)
            }),
            Show({
                get when() { return game(); },
                children: (gameNow) => CreateGameForm({
                    get game() { return gameNow(); },
                    onCreated: (tableId) =>
                    {
                        props.close(true);
                        navigate(`/app/play/${ tableId }`);
                    }
                })
            })
        );
    });
}

import { registerCatalogue } from '../shared/i18n/locale.store.ts';
import { coins as coinsEn } from './en/coins.ts';
import { coins as coinsFa } from './fa/coins.ts';

registerCatalogue({ en: coinsEn, fa: coinsFa });

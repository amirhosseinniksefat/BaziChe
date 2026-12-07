import { registerCatalogue } from '../shared/i18n/locale.store.ts';
import { auth as authEn } from './en/auth.ts';
import { auth as authFa } from './fa/auth.ts';

registerCatalogue({ en: authEn, fa: authFa });

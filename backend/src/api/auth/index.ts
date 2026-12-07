/** Auth: signing in with a username and password, guest entry, sessions, and the account a session belongs to. The module's public surface. */
import { EmailCode } from './entities/email-code.entity.ts';
import { PhoneCode } from './entities/phone-code.entity.ts';
import { Session } from './entities/session.entity.ts';
import { SiweNonce } from './entities/siwe-nonce.entity.ts';
import { User } from './entities/user.entity.ts';
import { Wallet } from './entities/wallet.entity.ts';

export * from './auth.contract.ts';
export { createIdentityPort, type IdentityPortDeps } from './auth.port.ts';
export { katabumpMail, noopMail, resendMail, smtpMail, type KatabumpConfig, type MailPort, type ResendConfig, type SmtpConfig } from './internal/mail.ts';
export { noopSms, type SmsPort } from './internal/sms.ts';
export {
    createIdentityService,
    type IdentityConfig,
    type ProfileRow,
    type SignedIn
} from './auth.service.ts';
export { type Attestation } from './entities/wallet.entity.ts';
export { EmailCode, PhoneCode, Session, SiweNonce, User, Wallet };

/** The module's entities, for the data source. */
export const AUTH_ENTITIES = [Session, SiweNonce, User, Wallet, PhoneCode, EmailCode];

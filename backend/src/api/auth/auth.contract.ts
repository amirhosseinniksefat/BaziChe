/**
 * What the auth module lets the browser and other modules' schemas see: its schemas, the types
 * they infer, its port and its rules. Nothing here reaches the database; another module's schemas,
 * types and routes import this file rather than `index.ts`, so the browser's typecheck never meets
 * a decorated entity.
 */
export { account, challenge, emailCodeInput, emailCodeResult, emailVerifyInput, guestInput, registerInput, registerResult, sessionState, signOutResult } from './auth.schema.ts';
export {
    type Account,
    type Challenge,
    type Established,
    type IdentityPort,
    type Registered,
    type SessionState
} from './auth.types.ts';
export { AUTH_REFUSALS, isAuthRefusal, type AuthRefusal } from './auth.refusals.ts';
export { isAdminAddress } from './auth.admin.ts';
export { deviceText, signInText, type VerifyInput, type VerifyResult, verifySignature } from './auth.signature.ts';

/**
 * Sending an activation code to an email.
 *
 * The email code is the step that ACTIVATES a registered account — registration is not complete
 * until the code is verified — so the sender is a launch decision, not a test convenience: with
 * the no-op sender below, the code is written to the server log and a tester reads it there, but
 * a real player receives nothing. A real sender implements this same interface (any SMTP
 * provider, or a transactional-mail API) and nothing else in the auth module changes when it
 * arrives. Account recovery runs through this same sender later, so the choice of provider is
 * also the choice of how a player gets back in.
 */
export interface MailPort
{
    /** Sends `code` to `email` (normalized to lower case). Throws when it cannot be sent. */
    sendCode(email: string, code: string): Promise<void>;
}

/** The test sender: writes the code to the log and sends nothing. Never use it past testing. */
export const noopMail: MailPort = {
    async sendCode(email, code)
    {
        // eslint-disable-next-line no-console
        console.log(`[mail:test] activation code for ${ email }: ${ code }`);
    }
};

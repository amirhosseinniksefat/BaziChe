/**
 * Sending a verification code to a phone.
 *
 * A code is worth nothing if it never arrives, and an SMS panel is worth money: every text costs
 * something, and no panel the team checked gives free texts for this. So the sender is a port and
 * the server runs with a no-op one until a panel is chosen: in tests the code is written to the
 * server log and the account works without it, and the panel is a launch decision, not a test
 * blocker. A real panel implements this same interface — Kavenegar, Melipayamak and Faraz SMS all
 * have one — and nothing else in the auth module changes when it arrives.
 */
export interface SmsPort
{
    /** Sends `code` to `phone` (a normalized `+98…` number). Throws when it cannot be sent. */
    sendCode(phone: string, code: string): Promise<void>;
}

/** The test sender: writes the code to the log and sends nothing. Never use it past testing. */
export const noopSms: SmsPort = {
    async sendCode(phone, code)
    {
        // eslint-disable-next-line no-console
        console.log(`[sms:test] verification code for ${ phone }: ${ code }`);
    }
};

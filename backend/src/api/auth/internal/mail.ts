import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { connect as netConnect, type Socket } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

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
 *
 * `smtpMail` below is that real sender: plain SMTP over the Node standard library, no new
 * dependency — EHLO, STARTTLS, AUTH LOGIN, then the message. It is chosen in
 * `core/compose/services.ts` whenever SMTP_USER and SMTP_PASS are written; otherwise the
 * no-op sender stays in place.
 *
 * Railway blocks outbound SMTP outright (ports 25/465/587 all time out from its network —
 * seen live 2026-12-07 as `AggregateError (ETIMEDOUT)` on both 587 and 465), so on Railway
 * the sender is `resendMail` instead: the Resend HTTPS API on port 443, which Railway never
 * blocks. It is chosen whenever RESEND_API_KEY is written, ahead of SMTP; SMTP stays as the
 * sender for a future permanent server whose network allows it.
 *
 * A third sender, `katabumpMail`, talks to a tiny relay API on a KataBump server that
 * sends through Gmail SMTP — the relay's network allows outbound SMTP. It is chosen
 * first, whenever KATABUMP_MAIL_URL and KATABUMP_MAIL_KEY are both written.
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

/** What the SMTP sender sends through: the account that sends, and the server it sends through. */
export interface SmtpConfig
{
    host: string;
    port: number;
    user: string;
    pass: string;
}

/** One SMTP step may not take longer than this; a stuck server fails instead of hanging a request. */
const STEP_TIMEOUT_MS = 15_000;

/** One SMTP reply: its three-digit code, and its text with continuation lines joined. */
interface SmtpReply
{
    code: number;
    text: string;
}

/**
 * One SMTP conversation on a socket: lines arrive buffered, and each command waits for its
 * reply. A reply may span lines (`250-...` then `250 ...`); the last line carries the code.
 */
class SmtpConversation
{
    private buffer = '';
    private queued: string[] = [];
    private waiting: Array<{ resolve: (line: string) => void; reject: (error: Error) => void }> = [];
    private failed: Error | null = null;

    constructor(private readonly socket: Socket)
    {
        socket.setEncoding('utf8');
        socket.setTimeout(STEP_TIMEOUT_MS, () => socket.destroy());
        socket.on('data', (chunk: Buffer) => this.onData(chunk.toString('utf8')));
        socket.on('error', (error) => this.fail(error));
        socket.on('close', () => this.fail(new Error('SMTP connection closed')));
    }

    /** Stops listening on this socket: used when the conversation moves to a TLS-wrapped socket. */
    detach(): void
    {
        this.socket.removeAllListeners('data');
        this.socket.removeAllListeners('error');
        this.socket.removeAllListeners('close');
    }

    private onData(chunk: string): void
    {
        this.buffer += chunk;

        let at = this.buffer.indexOf('\r\n');

        while (at >= 0)
        {
            const line = this.buffer.slice(0, at);
            this.buffer = this.buffer.slice(at + 2);
            const waiter = this.waiting.shift();

            if (waiter !== undefined)
            {
                waiter.resolve(line);
            }
            else
            {
                this.queued.push(line);
            }

            at = this.buffer.indexOf('\r\n');
        }
    }

    private fail(error: Error): void
    {
        if (this.failed !== null)
        {
            return;
        }

        this.failed = error;

        for (const waiter of this.waiting.splice(0))
        {
            waiter.reject(error);
        }
    }

    private readLine(): Promise<string>
    {
        if (this.failed !== null)
        {
            return Promise.reject(this.failed);
        }

        const queued = this.queued.shift();

        if (queued !== undefined)
        {
            return Promise.resolve(queued);
        }

        return new Promise<string>((resolve, reject) =>
        {
            const timer = setTimeout(() =>
            {
                const at = this.waiting.indexOf(entry);

                if (at >= 0)
                {
                    this.waiting.splice(at, 1);
                }

                reject(new Error('SMTP step timed out'));
            }, STEP_TIMEOUT_MS);

            const entry = {
                resolve: (line: string) =>
                {
                    clearTimeout(timer);
                    resolve(line);
                },
                reject: (error: Error) =>
                {
                    clearTimeout(timer);
                    reject(error);
                }
            };

            this.waiting.push(entry);
        });
    }

    private async readReply(): Promise<SmtpReply>
    {
        const lines: string[] = [];

        for (;;)
        {
            const line = await this.readLine();
            lines.push(line);

            if (line.length < 4 || line.charAt(3) !== '-')
            {
                break;
            }
        }

        const first = lines[0];

        return {
            code: Number.parseInt(first.slice(0, 3), 10),
            text: lines.map((line) => line.slice(4)).join(' ')
        };
    }

    /** Reads the server's greeting, which must be a 220. */
    async readGreeting(): Promise<void>
    {
        const reply = await this.readReply();

        if (reply.code !== 220)
        {
            throw new Error(`SMTP greeting failed: ${ reply.code } ${ reply.text }`);
        }
    }

    /** Sends one command and expects one reply code; anything else is a failure with the text. */
    async command(command: string, expect: number): Promise<void>
    {
        this.socket.write(`${ command }\r\n`);

        const reply = await this.readReply();

        if (reply.code !== expect)
        {
            // Never include the command text: the AUTH step sends the password as base64,
            // and it must not end up in the logs.
            throw new Error(`SMTP command failed: ${ reply.code } ${ reply.text }`);
        }
    }

    /** Writes raw bytes with no reply expected: the message itself, after DATA. */
    write(data: string): void
    {
        this.socket.write(data);
    }

    /** Reads the reply to the message itself, after DATA. */
    async readMessageReply(): Promise<void>
    {
        const reply = await this.readReply();

        if (reply.code !== 250)
        {
            throw new Error(`SMTP DATA failed: ${ reply.code } ${ reply.text }`);
        }
    }

    close(): void
    {
        this.socket.destroy();
    }
}

/** Wraps a connected socket in TLS, for STARTTLS and for implicit-TLS ports. */
function upgradeToTls(socket: Socket, host: string): Promise<SmtpConversation>
{
    return new Promise((resolve, reject) =>
    {
        const secured = tlsConnect({ socket, host, servername: host });
        secured.once('secureConnect', () => resolve(new SmtpConversation(secured)));
        secured.once('error', reject);
    });
}

/** Connects with a timeout: a server that never answers fails instead of hanging a request. */
function connectSocket(host: string, port: number): Promise<Socket>
{
    return new Promise((resolve, reject) =>
    {
        const socket = netConnect({ host, port });
        const timer = setTimeout(() =>
        {
            socket.destroy();
            reject(new Error('SMTP connect timed out'));
        }, STEP_TIMEOUT_MS);

        socket.once('connect', () =>
        {
            clearTimeout(timer);
            resolve(socket);
        });
        socket.once('error', (error) =>
        {
            clearTimeout(timer);
            reject(error);
        });
    });
}

/** The activation email's subject, shared by the SMTP and Resend senders. */
function activationSubject(): string
{
    return 'کد فعال‌سازی بازیچه';
}

/** The activation email's plain Persian body, shared by the SMTP and Resend senders. */
function activationBody(code: string): string
{
    return [
        'سلام!',
        '',
        'کد فعال‌سازی حساب بازیچه شما:',
        '',
        code,
        '',
        'این کد ۱۰ دقیقه معتبر است. اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید.',
        '',
        'بازیچه'
    ].join('\n');
}

/** The message itself: a Persian body, base64 so no line and no byte can confuse the transfer. */
function messageFor(to: string, code: string, from: string): string
{
    const subject = `=?UTF-8?B?${ Buffer.from(activationSubject(), 'utf8').toString('base64') }?=`;
    const body = activationBody(code);
    const encoded = Buffer.from(body, 'utf8').toString('base64').replace(/(.{76})/g, '$1\r\n');

    return [
        `From: Baziche <${ from }>`,
        `To: <${ to }>`,
        `Subject: ${ subject }`,
        'MIME-Version: 1.0',
        'Content-Type: text/plain; charset=utf-8',
        'Content-Transfer-Encoding: base64',
        '',
        encoded
    ].join('\r\n').replace(/^\./gm, '..') + '\r\n.\r\n';
}

/** One-line error detail for the log: name, Node error code when present, and message. */
function smtpErrorDetail(error: unknown): string
{
    if (error instanceof Error)
    {
        const code = 'code' in error && typeof (error as { code?: unknown }).code === 'string'
            ? ` (${ (error as { code: string }).code })`
            : '';

        return `${ error.name }${ code }: ${ error.message }`;
    }

    return String(error);
}

/**
 * The SMTP sender: connects, says hello, upgrades to TLS (STARTTLS, or implicit TLS on
 * port 465), signs in with the account, and sends the code as one message. A failure is
 * logged here as well as thrown: the caller swallows a failed send by design (the code row
 * is stored and resend is the recovery), so the log is where a dead sender is seen.
 */
export function smtpMail(config: SmtpConfig): MailPort
{
    return {
        async sendCode(email, code)
        {
            let conversation: SmtpConversation | null = null;

            try
            {
                const socket = await connectSocket(config.host, config.port);
                conversation = new SmtpConversation(socket);
                await conversation.readGreeting();

                if (config.port === 465)
                {
                    conversation.detach();
                    conversation = await upgradeToTls(socket, config.host);
                }
                else
                {
                    await conversation.command('EHLO baziche', 250);
                    await conversation.command('STARTTLS', 220);
                    conversation.detach();
                    conversation = await upgradeToTls(socket, config.host);
                }

                await conversation.command('EHLO baziche', 250);
                await conversation.command('AUTH LOGIN', 334);
                await conversation.command(Buffer.from(config.user, 'utf8').toString('base64'), 334);
                await conversation.command(Buffer.from(config.pass, 'utf8').toString('base64'), 235);
                await conversation.command(`MAIL FROM:<${ config.user }>`, 250);
                await conversation.command(`RCPT TO:<${ email }>`, 250);
                await conversation.command('DATA', 354);
                conversation.write(messageFor(email, code, config.user));
                await conversation.readMessageReply();
                await conversation.command('QUIT', 221).catch(() => undefined);
            }
            catch (error)
            {
                // eslint-disable-next-line no-console
                console.error(`[mail:smtp] could not send code to ${ email }: ${ smtpErrorDetail(error) }`);

                if (conversation !== null)
                {
                    conversation.close();
                }

                throw error;
            }
        }
    };
}

/** What the Resend sender sends through: its API key, and the address the code comes from. */
export interface ResendConfig
{
    apiKey: string;
    from: string;
}

/** What the KataBump relay sender sends through: the relay URL, and the shared secret. */
export interface KatabumpConfig
{
    url: string;
    key: string;
}

/**
 * The KataBump relay sender: one HTTPS POST to a tiny relay API running on a KataBump
 * server, which sends the code through Gmail SMTP. Railway blocks outbound SMTP
 * outright, but the relay's network allows it, so the code travels Railway -> HTTPS
 * -> relay -> Gmail SMTP -> the player. The relay checks the shared secret, so only
 * this server can ask it to send. The free KataBump server needs a manual renewal
 * every 4 days — if it lapses, sends fail here and the log shows `[mail:katabump]`.
 */
export function katabumpMail(config: KatabumpConfig): MailPort
{
    return {
        async sendCode(email, code)
        {
            const payload = JSON.stringify({ email, code, key: config.key });

            try
            {
                // The relay URL may be https:// (a domain) or http:// (a bare IP:port,
                // which is what KataBump shows) — pick the matching request function.
                const request = config.url.startsWith('https://') ? httpsRequest : httpRequest;

                await new Promise<void>((resolve, reject) =>
                {
                    const req = request(`${ config.url.replace(/\/$/, '') }/send-code`, {
                        method: 'POST',
                        headers: {
                            'Content-Type': 'application/json',
                            'Content-Length': Buffer.byteLength(payload)
                        },
                        timeout: STEP_TIMEOUT_MS
                    }, (res) =>
                    {
                        const chunks: Array<Buffer> = [];
                        res.on('data', (chunk: Buffer) => chunks.push(chunk));
                        res.on('end', () =>
                        {
                            const body = Buffer.concat(chunks).toString('utf8');
                            const status = res.statusCode ?? 0;

                            if (status >= 200 && status < 300)
                            {
                                resolve();
                            }
                            else
                            {
                                reject(new Error(`KataBump relay failed: ${ status } ${ body }`));
                            }
                        });
                    });
                    req.on('timeout', () => req.destroy(new Error('KataBump relay request timed out')));
                    req.on('error', reject);
                    req.write(payload);
                    req.end();
                });
            }
            catch (error)
            {
                // eslint-disable-next-line no-console
                console.error(`[mail:katabump] could not send code to ${ email }: ${ smtpErrorDetail(error) }`);

                throw error;
            }
        }
    };
}

/**
 * The Resend sender: one HTTPS POST to the Resend API (port 443), Node standard library
 * only, no new dependency. Railway blocks outbound SMTP outright, so this is the sender
 * that works there; the free tier allows 3,000 emails a month and 100 a day. Without a
 * verified domain, `from` must be `onboarding@resend.dev` and the recipient must be the
 * Resend account's own email — verifying a domain (for example the project's own domain)
 * unlocks sending to any player from an address on that domain.
 */
export function resendMail(config: ResendConfig): MailPort
{
    return {
        async sendCode(email, code)
        {
            const payload = JSON.stringify({
                from: config.from,
                to: [email],
                subject: activationSubject(),
                html: [
                    '<p>سلام!</p>',
                    '<p>کد فعال‌سازی حساب بازیچه شما:</p>',
                    `<p><strong>${ code }</strong></p>`,
                    '<p>این کد ۱۰ دقیقه معتبر است. اگر شما این درخواست را نداده‌اید، این ایمیل را نادیده بگیرید.</p>',
                    '<p>بازیچه</p>'
                ].join(''),
                text: activationBody(code)
            });

            try
            {
                await new Promise<void>((resolve, reject) =>
                {
                    const req = httpsRequest('https://api.resend.com/emails', {
                        method: 'POST',
                        headers: {
                            Authorization: `Bearer ${ config.apiKey }`,
                            'Content-Type': 'application/json',
                            'Content-Length': Buffer.byteLength(payload)
                        },
                        timeout: STEP_TIMEOUT_MS
                    }, (res) =>
                    {
                        const chunks: Array<Buffer> = [];
                        res.on('data', (chunk: Buffer) => chunks.push(chunk));
                        res.on('end', () =>
                        {
                            const body = Buffer.concat(chunks).toString('utf8');
                            const status = res.statusCode ?? 0;

                            if (status >= 200 && status < 300)
                            {
                                resolve();
                            }
                            else
                            {
                                reject(new Error(`Resend failed: ${ status } ${ body }`));
                            }
                        });
                    });
                    req.on('timeout', () => req.destroy(new Error('Resend request timed out')));
                    req.on('error', reject);
                    req.write(payload);
                    req.end();
                });
            }
            catch (error)
            {
                // eslint-disable-next-line no-console
                console.error(`[mail:resend] could not send code to ${ email }: ${ smtpErrorDetail(error) }`);

                throw error;
            }
        }
    };
}

/**
 * Asking a mail server to start TLS on a connection that began in the clear.
 *
 * SMTP, IMAP and POP3 each have their own words for it, and the same shape:
 * read the greeting, ask, and read whether the server agreed. Over a plain
 * "send a line, read a line" interface, so it is tested without a socket.
 */

export const STARTTLS_PROTOCOLS = ['smtp', 'imap', 'pop3'] as const;
export type StartTlsProtocol = (typeof STARTTLS_PROTOCOLS)[number];

export const STARTTLS_LABEL: Record<StartTlsProtocol, string> = {
  smtp: 'SMTP (mail sending)',
  imap: 'IMAP (mail reading)',
  pop3: 'POP3 (mail reading)',
};

/** The port each is usually offered on, with TLS started once connected. */
export const STARTTLS_PORT: Record<StartTlsProtocol, number> = { smtp: 587, imap: 143, pop3: 110 };

/** A line at a time, which is how all three talk. */
export interface LineTalk {
  /** The next line the server sends, without its line ending. Rejects if the server goes quiet or hangs up. */
  read(): Promise<string>;
  write(line: string): Promise<void>;
}

export class StartTlsError extends Error {}

/** What the server said, shortened to something that can sit in a reading. */
const quote = (line: string) => line.replace(/[^\x20-\x7e]/g, '').slice(0, 80);

/** Reads to the last line of a reply that may run over several (SMTP's "250-" lines, then "250 "). */
async function smtpReply(talk: LineTalk): Promise<string> {
  for (let guard = 0; guard < 50; guard++) {
    const line = await talk.read();
    if (!/^\d{3}-/.test(line)) return line;
  }
  throw new StartTlsError('The mail server sent too long a reply');
}

/** Gets the server to the point where the TLS handshake can begin, or throws a StartTlsError that says why not. */
export async function startTls(protocol: StartTlsProtocol, talk: LineTalk): Promise<void> {
  switch (protocol) {
    case 'smtp': {
      const greeting = await smtpReply(talk);
      if (!greeting.startsWith('220')) throw new StartTlsError(`The mail server did not greet us: "${quote(greeting)}"`);
      await talk.write('EHLO clearping.invalid');
      const hello = await smtpReply(talk);
      if (!hello.startsWith('250')) throw new StartTlsError(`The mail server refused EHLO: "${quote(hello)}"`);
      await talk.write('STARTTLS');
      const reply = await smtpReply(talk);
      if (!reply.startsWith('220')) throw new StartTlsError(`The mail server does not offer STARTTLS: "${quote(reply)}"`);
      return;
    }
    case 'imap': {
      const greeting = await talk.read();
      if (!/^\* (OK|PREAUTH)/i.test(greeting)) throw new StartTlsError(`The IMAP server did not greet us: "${quote(greeting)}"`);
      await talk.write('a1 STARTTLS');
      for (let guard = 0; guard < 50; guard++) {
        const line = await talk.read();
        if (/^a1 OK/i.test(line)) return;
        if (/^a1 (NO|BAD)/i.test(line)) throw new StartTlsError(`The IMAP server does not offer STARTTLS: "${quote(line)}"`);
      }
      throw new StartTlsError('The IMAP server did not answer STARTTLS');
    }
    case 'pop3': {
      const greeting = await talk.read();
      if (!greeting.startsWith('+OK')) throw new StartTlsError(`The POP3 server did not greet us: "${quote(greeting)}"`);
      await talk.write('STLS');
      const reply = await talk.read();
      if (!reply.startsWith('+OK')) throw new StartTlsError(`The POP3 server does not offer STLS: "${quote(reply)}"`);
      return;
    }
  }
}

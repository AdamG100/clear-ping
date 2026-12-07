import { describe, expect, it } from 'vitest'
import { startTls, StartTlsError, type LineTalk } from './starttls'

/** A server that says each of its lines in turn, and records what it was sent. */
function server(lines: string[]) {
  const sent: string[] = []
  const queue = [...lines]
  const talk: LineTalk = {
    read: async () => {
      const line = queue.shift()
      if (line === undefined) throw new StartTlsError('The server closed the connection')
      return line
    },
    write: async line => { sent.push(line) },
  }
  return { talk, sent }
}

describe('startTls', () => {
  it('asks an SMTP server for STARTTLS after its greeting and a hello with several lines', async () => {
    const { talk, sent } = server(['220 mail.example.net ESMTP', '250-mail.example.net', '250-SIZE 35882577', '250 STARTTLS', '220 Ready to start TLS'])
    await startTls('smtp', talk)
    expect(sent).toEqual(['EHLO clearping.invalid', 'STARTTLS'])
  })

  it('says so when an SMTP server does not offer it', async () => {
    const { talk } = server(['220 mail.example.net ESMTP', '250 mail.example.net', '502 5.5.1 Command not implemented'])
    await expect(startTls('smtp', talk)).rejects.toThrow('The mail server does not offer STARTTLS: "502 5.5.1 Command not implemented"')
  })

  it('says so when what answers is not a mail server', async () => {
    const { talk } = server(['SSH-2.0-OpenSSH_9.6'])
    await expect(startTls('smtp', talk)).rejects.toThrow('The mail server did not greet us: "SSH-2.0-OpenSSH_9.6"')
  })

  it('asks an IMAP server, ignoring the lines it says on the way', async () => {
    const { talk, sent } = server(['* OK IMAP4rev1 ready', '* CAPABILITY IMAP4rev1 STARTTLS', 'a1 OK Begin TLS negotiation now'])
    await startTls('imap', talk)
    expect(sent).toEqual(['a1 STARTTLS'])
  })

  it('says so when an IMAP server refuses', async () => {
    const { talk } = server(['* OK ready', 'a1 BAD STARTTLS not available'])
    await expect(startTls('imap', talk)).rejects.toThrow('The IMAP server does not offer STARTTLS')
  })

  it('asks a POP3 server for STLS', async () => {
    const { talk, sent } = server(['+OK POP3 ready', '+OK Begin TLS negotiation'])
    await startTls('pop3', talk)
    expect(sent).toEqual(['STLS'])
  })

  it('says so when a POP3 server refuses', async () => {
    const { talk } = server(['+OK POP3 ready', '-ERR unknown command'])
    await expect(startTls('pop3', talk)).rejects.toThrow('The POP3 server does not offer STLS: "-ERR unknown command"')
  })

  it('fails with the reason when the server hangs up', async () => {
    const { talk } = server([])
    await expect(startTls('pop3', talk)).rejects.toThrow('The server closed the connection')
  })

  it('shows nothing it should not of what a server said: only a short printable part', async () => {
    const { talk } = server([`\u0000\u0001${'x'.repeat(500)}`])
    await expect(startTls('pop3', talk)).rejects.toSatisfy((error: Error) => error.message.length < 150 && !/[\u0000-\u001f]/.test(error.message))
  })
})

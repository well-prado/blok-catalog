// A fake SMTP server (a sink) on Bun.listen, for this connector's tests. SMTP is not HTTP, so it does not sit on
// kit/fake-http.ts; it keeps the kit's habits: a free port on 127.0.0.1, every email recorded, reset() and stop().
// Run alone: bun fake/server.ts   (prints host, port, user and password to bind as the smtp connection)
// Replies follow RFC 5321 and it asks for AUTH PLAIN before MAIL. Recipients script what real servers do: REJECTED gets
// 550 at RCPT, BUSY 451 (try later), RELAY_DENIED 550 5.7.1, BAD_SYNTAX 553, CLOSING 421, and an email to DROPPED is taken whole, then the connection closes before the
// 250: it may have arrived.

export const FAKE_USER = "blok";
export const FAKE_PASSWORD = "fake-smtp-password";
export const REJECTED = "nobody@fake.test";
export const BUSY = "busy@fake.test";
export const DROPPED = "drop@fake.test";
export const RELAY_DENIED = "relay@elsewhere.test"; // 550 5.7.1: a policy refusal
export const BAD_SYNTAX = "bad-syntax@fake.test"; // 553 5.1.3: an address the server cannot read
export const CLOSING = "closing@fake.test"; // 421 4.3.2: the server is going away

export type Received = { from: string; to: string[]; data: string; user: string | null };
type Session = { buf: string; inData: boolean; user: string | null; from: string; to: string[]; lines: string[] };

const address = (line: string) => /<([^>]*)>/.exec(line)?.[1] ?? "";

function command(s: Session, line: string): string {
  const verb = line.slice(0, 4).toUpperCase();
  if (verb === "EHLO") return "250-fake.smtp\r\n250 AUTH PLAIN";
  if (verb === "HELO") return "250 fake.smtp";
  if (verb === "AUTH") {
    const [, user, pass] = Buffer.from(line.split(" ")[2] ?? "", "base64").toString().split("\0");
    if (user !== FAKE_USER || pass !== FAKE_PASSWORD) return "535 5.7.8 Authentication credentials invalid";
    s.user = user;
    return "235 2.7.0 Authentication successful";
  }
  if (verb === "MAIL") {
    if (!s.user) return "530 5.7.0 Authentication required";
    s.from = address(line);
    s.to = [];
    return "250 2.1.0 Ok";
  }
  if (verb === "RCPT") {
    const to = address(line);
    if (to === REJECTED) return `550 5.1.1 <${to}>: Recipient address rejected: User unknown`;
    if (to === BUSY) return `451 4.7.1 <${to}>: Too many messages, try again later`;
    if (to === RELAY_DENIED) return `550 5.7.1 <${to}>: Relay access denied`;
    if (to === BAD_SYNTAX) return `553 5.1.3 <${to}>: Bad recipient address syntax`;
    if (to === CLOSING) return "421 4.3.2 Service not available, closing transmission channel";
    s.to.push(to);
    return "250 2.1.5 Ok";
  }
  if (verb === "DATA") {
    if (!s.to.length) return "554 5.5.1 No valid recipients";
    s.inData = true;
    s.lines = [];
    return "354 End data with <CR><LF>.<CR><LF>";
  }
  if (verb === "RSET") return (s.to = []), "250 2.0.0 Ok";
  if (verb === "NOOP") return "250 2.0.0 Ok";
  if (verb === "QUIT") return "221 2.0.0 Bye";
  return "502 5.5.2 Command not recognized";
}

export function startFakeSmtp() {
  const received: Received[] = [];
  let connections = 0;
  const server = Bun.listen<Session>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open(sock) {
        connections++;
        sock.data = { buf: "", inData: false, user: null, from: "", to: [], lines: [] };
        sock.write("220 fake.smtp ESMTP\r\n");
      },
      data(sock, chunk) {
        const s = sock.data;
        s.buf += chunk.toString();
        for (let i = s.buf.indexOf("\r\n"); i >= 0; i = s.buf.indexOf("\r\n")) {
          const line = s.buf.slice(0, i);
          s.buf = s.buf.slice(i + 2);
          if (!s.inData) {
            const reply = command(s, line);
            sock.write(`${reply}\r\n`);
            if (reply.startsWith("221")) sock.end();
            continue;
          }
          if (line !== ".") {
            s.lines.push(line.startsWith("..") ? line.slice(1) : line); // undo dot-stuffing
            continue;
          }
          s.inData = false;
          received.push({ from: s.from, to: s.to, data: s.lines.join("\r\n"), user: s.user });
          if (s.to.includes(DROPPED)) return void sock.end();
          sock.write(`250 2.0.0 Ok: queued as fake-${received.length}\r\n`);
        }
      },
    },
  });
  return {
    host: "127.0.0.1",
    port: server.port,
    received,
    connections: () => connections,
    reset: () => {
      received.length = 0;
      connections = 0;
    },
    stop: () => server.stop(true),
  };
}

if (import.meta.main) {
  const fake = startFakeSmtp();
  console.log(`fake SMTP on ${fake.host}:${fake.port}  (user: ${FAKE_USER}, password: ${FAKE_PASSWORD}, secure: false)`);
}

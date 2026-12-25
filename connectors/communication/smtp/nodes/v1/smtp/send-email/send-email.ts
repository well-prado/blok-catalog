// smtp/send-email@1: sends an email through an SMTP server with nodemailer.
// Host and login come only from the step's `smtp` connection. SMTP takes no idempotency key and offers no way to ask
// whether an email went out, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after it began)
// sends nothing and answers maybe_sent.
import nodemailer from "nodemailer";

type Addresses = string | string[];
type Input = {
  from: string;
  to: Addresses;
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  cc?: Addresses;
  bcc?: Addresses;
  attachments?: { filename: string; contentBase64: string; contentType?: string; contentId?: string }[];
  headers?: Record<string, string>;
};
type Ctx = {
  stepStarts?: number | null;
  connections?: {
    smtp?: {
      host?: string;
      port?: number | string;
      user?: string;
      password?: string;
      secure?: boolean | string;
      requireTLS?: boolean | string;
      ignoreTLS?: boolean | string;
      servername?: string;
      ca?: string;
      dkimDomain?: string;
      dkimSelector?: string;
      dkimPrivateKey?: string;
    };
  };
};
type Output = {
  status: "sent" | "maybe_sent";
  messageId?: string;
  accepted?: string[];
  rejected?: string[];
  id: string;
  provider: "smtp";
};

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const addresses = (list: (string | { address: string })[]) => list.map((a) => (typeof a === "string" ? a : a.address));
const MAYBE = "; the email may have been sent";

// A server's reply (e.responseCode, RFC 5321) to the STANDARD.md common codes.
function replyFailure(code: number, reply: string) {
  const said = `the SMTP server answered ${reply}`;
  if (code === 530 || code === 534 || code === 535) return fail("unauthorized", said); // AUTH required, too weak, refused
  if (code >= 400 && code < 500) {
    // 450/451/452 with the server's own words for "too many": a limit; any other 4xx (421 closing, greylisting): busy.
    if (/too many|rate|limit|try (again )?later/i.test(reply) && code !== 421) return fail("rate_limited", said);
    return fail("upstream_unavailable", said);
  }
  if (/^5\.7\.\d/.test(reply.replace(/^\d{3}[ -]/, ""))) return fail("forbidden", said); // policy: relay denied, sender not allowed
  if (code === 501 || code === 553 || code === 555) return fail("invalid_input", said); // a malformed address or parameter
  return fail("provider_rejected", said); // 550 mailbox unknown, 552 too big, 554 transaction failed, …
}

// nodemailer's e.code says where it failed (EAUTH, EENVELOPE, ECONNECTION, …) and e.responseCode carries the server's
// reply code when there was one. Messages quote the server's reply, never the login.
function smtpFailure(e: any) {
  if (!e?.code) return e;
  const reply = typeof e.response === "string" ? e.response : "";
  const code = Number(e.responseCode) || 0;
  if (e.code === "ETLS") return fail("provider_rejected", `the SMTP server gave no secure channel, so nothing was sent: ${e.message}`);
  if (code) return replyFailure(code, reply);
  if (e.code === "EAUTH" || e.code === "ENOAUTH") return fail("unauthorized", `the SMTP server refused the login (${e.code})`);
  if (e.code === "EENVELOPE" || e.code === "EMESSAGE") return fail("invalid_input", `the email cannot be sent (${e.code}): ${e.message}`);
  if (e.code === "ETIMEDOUT") return fail("timeout", `the SMTP server did not answer in time${MAYBE}`);
  return fail("upstream_unavailable", `the SMTP server did not answer (${e.code})${MAYBE}`);
}

const yes = (field: boolean | string | undefined) => field === true || field === "true";
const empty = (a: Addresses | undefined) => (Array.isArray(a) ? !a.some((s) => s?.trim()) : !a?.trim());

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.smtp;
  if (!conn?.host) throw new Error("the smtp connection has no host field");
  if (empty(input.to)) throw fail("invalid_input", "to is empty");
  if (!input.from?.trim()) throw fail("invalid_input", "from is empty");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "smtp" };

  // Connection fields may arrive as text ("587", "true"), the way `blokctl connection add --field` stores them.
  const secure = yes(conn.secure);
  if (yes(conn.requireTLS) && yes(conn.ignoreTLS)) throw fail("invalid_input", "the smtp connection says both requireTLS and ignoreTLS");
  const transport = nodemailer.createTransport({
    host: conn.host,
    port: conn.port ? Number(conn.port) : secure ? 465 : 587,
    secure,
    requireTLS: yes(conn.requireTLS),
    ignoreTLS: yes(conn.ignoreTLS),
    tls: conn.ca || conn.servername ? { ...(conn.ca && { ca: conn.ca }), ...(conn.servername && { servername: conn.servername }) } : undefined,
    dkim: conn.dkimDomain && conn.dkimSelector && conn.dkimPrivateKey ? { domainName: conn.dkimDomain, keySelector: conn.dkimSelector, privateKey: conn.dkimPrivateKey } : undefined,
    auth: conn.user ? { user: conn.user, pass: conn.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  try {
    const { from, to, subject, text, html, replyTo, cc, bcc, headers } = input;
    const attachments = input.attachments?.map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.contentBase64, "base64"),
      contentType: a.contentType,
      cid: a.contentId,
      contentDisposition: a.contentId ? ("inline" as const) : ("attachment" as const),
    }));
    const info = await transport.sendMail({ from, to, subject, text, html, replyTo, cc, bcc, headers, attachments });
    return {
      status: "sent",
      messageId: info.messageId,
      accepted: addresses(info.accepted),
      rejected: addresses(info.rejected),
      id: info.messageId ?? "",
      provider: "smtp",
    };
  } catch (e) {
    throw smtpFailure(e);
  } finally {
    transport.close();
  }
}

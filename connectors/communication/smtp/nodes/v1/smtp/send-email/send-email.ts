// smtp/send-email@1: sends an email through an SMTP server with nodemailer.
// Host and login come only from the step's `smtp` connection. SMTP takes no idempotency key and offers no way to ask
// whether an email went out, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after it began)
// sends nothing and answers maybe_sent.
import nodemailer from "nodemailer";

type Input = { from: string; to: string | string[]; subject: string; text?: string; html?: string; replyTo?: string };
type Ctx = {
  stepStarts?: number | null;
  connections?: {
    smtp?: { host?: string; port?: number | string; user?: string; password?: string; secure?: boolean | string };
  };
};
type Output = { status: "sent" | "maybe_sent"; messageId?: string; accepted?: string[]; rejected?: string[] };

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const addresses = (list: (string | { address: string })[]) => list.map((a) => (typeof a === "string" ? a : a.address));

// nodemailer's e.code says where it failed (EAUTH, EENVELOPE, ECONNECTION, …) and e.responseCode carries the server's
// reply code when there was one. Messages quote the server's reply, never the login.
function smtpFailure(e: any) {
  if (!e?.code) return e;
  const reply = typeof e.response === "string" ? e.response : "";
  const code = Number(e.responseCode) || 0;
  if (code >= 400 && code < 500) return fail("smtp_rate_limited", `the SMTP server deferred the email, try later: ${reply}`);
  if (code >= 500 || ["EAUTH", "ENOAUTH", "EENVELOPE", "EMESSAGE"].includes(e.code))
    return fail("smtp_refused", `the SMTP server refused the email (${e.code}): ${reply || e.message}`);
  return fail("smtp_unreachable", `the SMTP server did not answer (${e.code}); the email may have been sent`);
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = ctx.connections?.smtp;
  if (!conn?.host) throw new Error("the smtp connection has no host field");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };

  // Connection fields may arrive as text ("587", "true"), the way `blokctl connection add --field` stores them.
  const secure = conn.secure === true || conn.secure === "true";
  const transport = nodemailer.createTransport({
    host: conn.host,
    port: conn.port ? Number(conn.port) : secure ? 465 : 587,
    secure,
    auth: conn.user ? { user: conn.user, pass: conn.password } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
  try {
    const { from, to, subject, text, html, replyTo } = input;
    const info = await transport.sendMail({ from, to, subject, text, html, replyTo });
    return { status: "sent", messageId: info.messageId, accepted: addresses(info.accepted), rejected: addresses(info.rejected) };
  } catch (e) {
    throw smtpFailure(e);
  } finally {
    transport.close();
  }
}

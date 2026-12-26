// Shared by the imap nodes (ejected with them): one signed-in connection per call with one mailbox open, and the
// server's refusals mapped to the catalog's common codes, never carrying the password.
import { ImapFlow, type FetchMessageObject, type SearchObject } from "imapflow";

export type { SearchObject };

export type Conn = {
  host?: string;
  port?: number | string;
  user?: string;
  password?: string;
  accessToken?: string;
  security?: string; // tls (default), starttls or none
};
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { imap?: Conn } };
export type Address = { name: string; address: string };

const CONNECT_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 60_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function client(ctx: Ctx): ImapFlow {
  const conn = ctx.connections?.imap;
  if (!conn?.host || !conn.user || !(conn.password || conn.accessToken))
    throw new Error("the imap connection needs the fields host, user and password (or accessToken)");
  const security = conn.security || "tls";
  if (!["tls", "starttls", "none"].includes(security)) throw new Error("the imap connection's security must be tls, starttls or none");
  return new ImapFlow({
    host: conn.host,
    port: Number(conn.port || (security === "tls" ? 993 : 143)),
    secure: security === "tls",
    doSTARTTLS: security === "starttls", // true: refuse to go on in the clear
    auth: conn.accessToken ? { user: conn.user, accessToken: conn.accessToken } : { user: conn.user, pass: conn.password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: CONNECT_TIMEOUT_MS,
    greetingTimeout: CONNECT_TIMEOUT_MS,
    socketTimeout: SOCKET_TIMEOUT_MS,
  });
}

// Runs `work` with the mailbox open, then signs out. A given uidValidity must still be the mailbox's: when the server
// renumbers a mailbox, an old uid names another message.
export async function inMailbox<T>(
  ctx: Ctx,
  where: { mailbox?: string; uidValidity?: string; readOnly?: boolean },
  work: (imap: ImapFlow, uidValidity: string) => Promise<T>,
): Promise<T> {
  const imap = client(ctx);
  imap.on("error", () => {}); // the pending command rejects too
  const mailbox = where.mailbox ?? "INBOX";
  try {
    await imap.connect();
    const open = await imap.mailboxOpen(mailbox, { readOnly: where.readOnly ?? false }).catch((e) => {
      throw e?.responseStatus === "NO" ? fail("not_found", `the mailbox "${mailbox}" cannot be opened`) : e;
    });
    const uidValidity = String(open.uidValidity);
    if (where.uidValidity && where.uidValidity !== uidValidity)
      throw fail("conflict", `the mailbox was renumbered (uidValidity is ${uidValidity}, not ${where.uidValidity}): list it again`);
    return await work(imap, uidValidity);
  } catch (e) {
    throw failure(e);
  } finally {
    await Promise.race([imap.logout().catch(() => {}), new Promise((r) => setTimeout(r, 2_000))]);
    imap.close();
  }
}

export const addresses = (list: { name?: string; address?: string }[] = []): Address[] =>
  list.map((a) => ({ name: a.name ?? "", address: a.address ?? "" }));

// \Recent says something about this session only, so it is left out.
export const flagsOf = (flags?: Set<string>) => [...(flags ?? [])].filter((f) => f !== "\\Recent").sort();

export const iso = (date: Date | string | undefined): string | null => {
  const at = date ? new Date(date) : null;
  return at && !Number.isNaN(at.getTime()) ? at.toISOString() : null;
};

// A message without its body, as the nodes that list messages answer it.
export const headerOf = (m: FetchMessageObject) => ({
  uid: m.uid, messageId: m.envelope?.messageId ?? null, subject: m.envelope?.subject ?? "", from: addresses(m.envelope?.from),
  to: addresses(m.envelope?.to), date: iso(m.envelope?.date), receivedAt: iso(m.internalDate), size: m.size ?? 0, flags: flagsOf(m.flags),
});

const OURS = new Set(["not_found", "conflict", "invalid_input", "imap_too_large", "upstream_unavailable"]);

function failure(e: any): Error {
  if (OURS.has(e?.code)) return e;
  const said = String(e?.responseText ?? e?.message ?? "");
  if (e?.authenticationFailed) return fail("unauthorized", `the server refused the login (${said})`);
  if (/certificate/i.test(said)) return new Error(`the imap connection's TLS failed (${said})`);
  if (/STARTTLS/.test(said)) return new Error("the imap server offers no STARTTLS: set the connection's security to tls or none");
  if (e?.serverResponseCode === "OVERQUOTA") return fail("quota_exceeded", said);
  if (e?.serverResponseCode === "NOPERM") return fail("forbidden", said);
  if (["UNAVAILABLE", "INUSE", "LIMIT", "SERVERBUG"].includes(e?.serverResponseCode)) return fail("upstream_unavailable", said);
  if (e?.responseStatus === "NO" || e?.responseStatus === "BAD") return fail("invalid_input", said);
  if (typeof e?.code === "string") return fail("upstream_unavailable", `the IMAP server did not answer (${e.code})`);
  return e; // a bug: an unexpected 500
}

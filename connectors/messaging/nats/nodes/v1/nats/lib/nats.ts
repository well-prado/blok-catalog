// Shared by the nats nodes (ejected with them): one connection per call, and the server's refusals mapped to the
// catalog's common codes, never carrying a credential.
import { credsAuthenticator, connect, headers as newHeaders, type MsgHdrs, type NatsConnection, type NodeConnectionOptions } from "@nats-io/transport-node";
import { Kvm, type KV } from "@nats-io/kv";

export { jetstream, jetstreamManager, AckPolicy, DeliverPolicy, type ConsumerInfo, type JsMsg } from "@nats-io/jetstream";
export type { KV };

export type Conn = { url?: string; user?: string; password?: string; token?: string; creds?: string; ca?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { nats?: Conn } };

const CONNECT_TIMEOUT_MS = 10_000;
const FLUSH_TIMEOUT_MS = 10_000;

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// A PEM or a .creds file bound from a shell often holds the two characters \n in place of a line break.
const lines = (text: string) => text.replaceAll("\\n", "\n");

function options(conn: Conn | undefined): NodeConnectionOptions {
  const servers = (conn?.url ?? "").split(",").map((s) => s.trim());
  // What is wrong is not said with the URL, which may hold a password.
  if (!servers.every((s) => /^(nats|tls):\/\/[^@/\s]+$/.test(s)))
    throw new Error("the nats connection's url is not a nats:// or tls:// URL without a login (those go in its user, password, token or creds)");
  const tls = conn!.ca || servers.some((s) => s.startsWith("tls:"));
  return {
    servers,
    reconnect: false,
    timeout: CONNECT_TIMEOUT_MS,
    ...(conn!.creds ? { authenticator: credsAuthenticator(new TextEncoder().encode(lines(conn!.creds))) }
      : conn!.token ? { token: conn!.token }
        : conn!.user ? { user: conn!.user, pass: conn!.password } : {}),
    ...(tls ? { tls: conn!.ca ? { ca: lines(conn!.ca) } : {} } : {}),
  };
}

// Runs `work` on a new connection. `closed` is the error when none can be opened: nothing was asked of the server yet.
export async function session<T>(ctx: Ctx, closed: string, work: (nc: NatsConnection) => Promise<T>): Promise<T> {
  const given = options(ctx.connections?.nats);
  const nc = await connect(given).catch((e) => Promise.reject(nameOf(e, closed)));
  // The server refuses a subject the user may not use on the connection, not in an answer to the call.
  let gone = (_: Error): void => {};
  const lost = new Promise<never>((_, reject) => (gone = reject));
  lost.catch(() => {});
  void (async () => {
    for await (const s of nc.status()) if (s.type === "error") gone(nameOf(s.error));
  })();
  void nc.closed().then((e) => gone(e ? nameOf(e) : fail("upstream_unavailable", "the NATS server closed the connection")));
  try {
    return await Promise.race([work(nc), lost]);
  } catch (e) {
    throw nameOf(e);
  } finally {
    await nc.close().catch(() => {});
  }
}

// The server has read everything sent before, and has refused what it refuses.
export async function flush(nc: NatsConnection): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(fail("upstream_unavailable", "the NATS server did not answer in time")), FLUSH_TIMEOUT_MS);
  });
  try {
    await Promise.race([nc.flush(), late]);
    await new Promise((resolve) => setTimeout(resolve, 0)); // a refusal read with the answer is heard first
  } finally {
    clearTimeout(timer);
  }
}

// JetStream's own error codes: a wrong last sequence (a key's revision too), another stream than the expected one, and a
// stream or an account that is full.
const CONFLICT = new Set([10060, 10071, 10164]);
const FULL = new Set([10023, 10028, 10047, 10077, 10110, 10122]);
const TOO_LARGE = 10054;

function* chain(e: any): Generator<any> {
  for (let depth = 0; e && depth < 5; e = e.cause, depth++) yield e;
}

export const isNoResponders = (e: unknown) => [...chain(e)].some((c) => c.name === "NoRespondersError" || c.isNoResponders?.() === true);
export const isTimeout = (e: unknown) => [...chain(e)].some((c) => c.name === "TimeoutError");

const OURS = /^[a-z]+(_[a-z]+)+$|^(conflict|forbidden|timeout|unauthorized)$/;

export function nameOf(e: any, lost = "upstream_unavailable"): Error {
  if (typeof e?.code === "string" && OURS.test(e.code)) return e;
  const said = String(e?.message ?? e);
  const names = new Set([...chain(e)].map((c) => c.name));
  if (names.has("PermissionViolationError")) return fail("forbidden", said);
  if (names.has("AuthorizationError") || names.has("UserAuthenticationExpiredError")) return fail("unauthorized", said);
  const api = [...chain(e)].map((c) => c.code).find((c) => typeof c === "number");
  if (names.has("StreamNotFoundError") || names.has("ConsumerNotFoundError")) return fail("not_found", said);
  if (api !== undefined && CONFLICT.has(api)) return fail("conflict", said);
  if (api === TOO_LARGE) return fail("invalid_input", said);
  if (api !== undefined && FULL.has(api) || /^(maximum|insufficient) /.test(said)) return fail("quota_exceeded", said);
  if (names.has("JetStreamNotEnabled")) return fail("invalid_input", "JetStream is not on for this NATS server or account");
  if (names.has("JetStreamApiError")) return (e.status ?? 0) >= 500 ? fail("upstream_unavailable", said) : fail("invalid_input", said);
  if (names.has("InvalidSubjectError") || names.has("InvalidArgumentError") || names.has("InvalidNameError")) return fail("invalid_input", said);
  if ([...chain(e)].some((c) => /certificate/i.test(String(c.message)))) return new Error(`the nats connection's TLS failed (${said}): set its ca field`);
  if (/^(Connection|Timeout|Request|NoResponders|ClosedConnection|DrainingConnection|JetStream|Protocol)/.test(e?.name ?? "") || typeof e?.code === "string")
    return fail(lost, `the NATS server did not answer (${said})`);
  return e; // a bug: an unexpected 500
}

// Bytes to send: `text` as it is, anything else as JSON, or the bytes of `base64`. Exactly one of them.
export function bytesOf(value: unknown, base64: string | undefined, name: string): Uint8Array {
  if ((value === undefined) === (base64 === undefined)) throw fail("invalid_input", `give ${name} or contentBase64, one of them`);
  if (base64 !== undefined) return new Uint8Array(Buffer.from(base64, "base64"));
  return new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));
}

export type Format = "text" | "json" | "base64";
export function valueOf(bytes: Uint8Array, format?: Format): unknown {
  if (format === "base64") return Buffer.from(bytes).toString("base64");
  const text = Buffer.from(bytes).toString("utf8");
  if (format !== "json") return text;
  try {
    return JSON.parse(text);
  } catch {
    return text; // one message that is not JSON does not hold the others
  }
}

export function subjectOf(subject: string): string {
  if (/[\s*>]|^\.|\.$|\.\./.test(subject)) throw fail("invalid_input", "a subject to send to holds no *, >, space or empty part");
  return subject;
}

export function headersOf(given: Record<string, string> | undefined): MsgHdrs | undefined {
  if (!given || !Object.keys(given).length) return undefined;
  const h = newHeaders();
  for (const [name, value] of Object.entries(given)) {
    try {
      h.set(name, value);
    } catch {
      throw fail("invalid_input", `"${name}" is not a header NATS takes`);
    }
  }
  return h;
}

export const plain = (h: MsgHdrs | undefined): Record<string, string> => Object.fromEntries((h?.keys() ?? []).map((name) => [name, h!.get(name)]));

export function keyOf(key: string): string {
  if (/^\.|\.$|\.\./.test(key)) throw fail("invalid_input", "a key has no empty part: no dot at an end, nor two together");
  return key;
}

// status() asks for the bucket, which open() alone does not when it is missing.
export async function bucket(nc: NatsConnection, name: string): Promise<KV> {
  const kv = await new Kvm(nc).open(name);
  await kv.status();
  return kv;
}

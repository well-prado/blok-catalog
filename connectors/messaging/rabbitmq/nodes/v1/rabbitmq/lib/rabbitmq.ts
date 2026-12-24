// Shared by the rabbitmq nodes (ejected with them): one AMQP connection per URL for the worker's life, a channel per
// call, and the broker's refusals mapped to the catalog's common codes, never carrying the URL.
import amqp, { type ChannelModel, type ConsumeMessage, type GetMessage } from "amqplib";

export type { ConsumeMessage, GetMessage };

export type Conn = { url?: string; ca?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { rabbitmq?: Conn } };

const CONNECT_TIMEOUT_MS = 10_000;
const connections = new Map<string, Promise<ChannelModel>>();

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

// The shared connection, or the `closed` error when none can be opened: nothing was asked of the broker yet.
export async function connect(ctx: Ctx, closed: string): Promise<ChannelModel> {
  const conn = ctx.connections?.rabbitmq;
  // Never the driver's message for a bad URL: it can hold the password.
  if (!conn?.url || !/^amqps?:\/\//.test(conn.url) || !URL.canParse(conn.url))
    throw new Error("the rabbitmq connection's url is not an amqp:// or amqps:// URL");
  const key = JSON.stringify(conn);
  let open = connections.get(key);
  if (!open) {
    // A PEM bound from a shell often holds the two characters \n in place of a line break.
    const ca = conn.ca ? { ca: [Buffer.from(conn.ca.replaceAll("\\n", "\n"))] } : {};
    open = amqp.connect(conn.url, { timeout: CONNECT_TIMEOUT_MS, ...ca });
    connections.set(key, open);
    const forget = () => void (connections.get(key) === open && connections.delete(key));
    open.then((c) => (c.on("error", () => {}), c.on("close", forget)), forget);
  }
  try {
    return await open;
  } catch (e: any) {
    const said = String(e?.message ?? "");
    if (/ACCESS_REFUSED|ACCESS-REFUSED/.test(said)) throw fail("unauthorized", "RabbitMQ refused the login");
    if (/ConnectionOpenOk/.test(said)) throw fail("forbidden", "the virtual host does not exist, or this user may not use it");
    if (/certificate/i.test(said)) throw new Error(`the rabbitmq connection's TLS failed (${said}): set its ca field`);
    throw fail(closed, `RabbitMQ did not answer (${e?.code ?? "no connection"})`);
  }
}

// A channel error's reply code (AMQP 0-9-1) as a common code; anything else means the channel or connection was lost.
export function failure(e: any, lost = "upstream_unavailable"): Error {
  if (typeof e?.code === "string" && !/^E[A-Z]+$/.test(e.code)) return e; // ours
  const said = String(e?.message ?? "").replace(/^.*?with message /, "").replaceAll('"', "");
  if (e?.code === 403) return fail("forbidden", said);
  if (e?.code === 404) return fail("not_found", said);
  if (e?.code === 405) return fail("conflict", said); // another connection holds the queue for itself
  if (e?.code === 406) return fail("invalid_input", said); // a message over max_message_size, a bad argument
  return fail(lost, `the connection to RabbitMQ was lost (${e?.code ?? said})`);
}

export type Format = "text" | "json" | "base64";
export type Message = {
  value: unknown; messageId: string | null; exchange: string; routingKey: string; contentType: string | null; headers: unknown;
  redelivered: boolean; sentAt: string | null;
};

function valueOf(bytes: Buffer, format?: Format): unknown {
  if (format === "base64") return bytes.toString("base64");
  const text = bytes.toString("utf8");
  if (format !== "json") return text;
  try {
    return JSON.parse(text);
  } catch {
    return text; // one message that is not JSON does not hold the others
  }
}

export const messageOf = ({ content, fields, properties: p }: ConsumeMessage | GetMessage, format?: Format): Message => ({
  value: valueOf(content, format), messageId: p.messageId ?? null, exchange: fields.exchange, routingKey: fields.routingKey,
  contentType: p.contentType ?? null, headers: p.headers ?? {}, redelivered: fields.redelivered,
  sentAt: p.timestamp ? new Date(p.timestamp * 1000).toISOString() : null,
});

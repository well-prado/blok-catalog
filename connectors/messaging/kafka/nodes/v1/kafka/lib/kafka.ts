// Shared by the kafka nodes (ejected with them): the client's options from the connection, one producer and one reader
// per connection for the worker's life, a topic's partitions, and failures mapped to the catalog's common codes.
import { Consumer, Producer, stringSerializers, type BaseOptions } from "@platformatic/kafka";

export type { Consumer };

export type Conn = { brokers?: string; tls?: string; ca?: string; user?: string; password?: string; mechanism?: string };
export type Ctx = { stepKey?: string | null; stepStarts?: number | null; connections?: { kafka?: Conn } };
export type Topic = { id: string; partitions: { leader: number }[] };

const CONNECT_TIMEOUT_MS = 5_000;
const REQUEST_TIMEOUT_MS = 30_000;
const MECHANISMS = ["PLAIN", "SCRAM-SHA-256", "SCRAM-SHA-512"];

export const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

function options(ctx: Ctx): BaseOptions {
  const conn = ctx.connections?.kafka;
  const brokers = conn?.brokers?.split(",").map((b) => b.trim()).filter(Boolean) ?? [];
  if (!conn || !brokers.length) throw new Error("the kafka connection has no brokers field");
  const tls = conn.tls || "verify";
  if (!["verify", "no-verify", "off"].includes(tls)) throw new Error("the kafka connection's tls must be verify, no-verify or off");
  const mechanism = conn.mechanism || "PLAIN";
  if (!MECHANISMS.includes(mechanism)) throw new Error(`the kafka connection's mechanism must be one of ${MECHANISMS.join(", ")}`);
  return {
    clientId: "blok",
    bootstrapBrokers: brokers,
    connectTimeout: CONNECT_TIMEOUT_MS,
    timeout: REQUEST_TIMEOUT_MS,
    retries: 2,
    retryDelay: 250,
    autocreateTopics: false,
    ...(tls === "off" ? {} : {
      // A PEM bound from a shell often holds the two characters \n in place of a line break.
      tls: { rejectUnauthorized: tls === "verify", ...(conn.ca ? { ca: conn.ca.replaceAll("\\n", "\n") } : {}) },
      tlsServerName: true,
    }),
    ...(conn.user ? { sasl: { mechanism: mechanism as "PLAIN", username: conn.user, password: conn.password ?? "" } } : {}),
  };
}

type Client = { close: (force?: boolean) => Promise<void> };
function shared<T extends Client>(make: (options: BaseOptions) => T) {
  const clients = new Map<string, T>();
  const keyOf = (ctx: Ctx) => JSON.stringify(ctx.connections?.kafka ?? {});
  return {
    get(ctx: Ctx): T {
      const found = clients.get(keyOf(ctx)) ?? make(options(ctx));
      clients.set(keyOf(ctx), found);
      return found;
    },
    // After a failure the next call starts from a new client: a producer's sequence may be broken.
    drop(ctx: Ctx) {
      const old = clients.get(keyOf(ctx));
      clients.delete(keyOf(ctx));
      void old?.close(true).catch(() => {});
    },
  };
}
// Idempotent: the producer's own resends after a lost answer never write a record twice.
export const producers = shared((o) => new Producer({ ...o, serializers: stringSerializers, idempotent: true, acks: -1 }));
export const readers = shared((o) => new Consumer({ ...o, groupId: "blok-read" })); // never joins the group

// The topic's partitions, asked of the cluster now.
export async function topicOf(client: { metadata: (o: object) => Promise<any> }, name: string): Promise<Topic> {
  const { topics } = await within(client.metadata({ topics: [name], forceUpdate: true }));
  const topic = topics.get(name);
  if (!topic?.partitions.length) throw fail("not_found", `no topic "${name}"`);
  return topic;
}

export async function within<T>(work: Promise<T>, ms = REQUEST_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(fail("upstream_unavailable", `Kafka did not answer in ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    work.catch(() => {});
  }
}

const REFUSED: Record<string, string> = {
  UNKNOWN_TOPIC_OR_PARTITION: "not_found", UNKNOWN_TOPIC_ID: "not_found", OFFSET_OUT_OF_RANGE: "conflict",
  TOPIC_AUTHORIZATION_FAILED: "forbidden", CLUSTER_AUTHORIZATION_FAILED: "forbidden", GROUP_AUTHORIZATION_FAILED: "forbidden",
  INVALID_TOPIC_EXCEPTION: "invalid_input", MESSAGE_TOO_LARGE: "invalid_input", RECORD_LIST_TOO_LARGE: "invalid_input",
  INVALID_RECORD: "invalid_input", INVALID_TIMESTAMP: "invalid_input", POLICY_VIOLATION: "provider_rejected",
  SASL_AUTHENTICATION_FAILED: "unauthorized", UNSUPPORTED_SASL_MECHANISM: "unauthorized", ILLEGAL_SASL_STATE: "unauthorized",
};
const OURS = new Set(["invalid_input", "not_found", "conflict", "upstream_unavailable", "kafka_not_sent"]);

// The client nests a broker's answer inside its own errors: every one of them, outermost first.
function chain(e: any, seen = new Set<unknown>()): any[] {
  if (!e || typeof e !== "object" || seen.has(e)) return [];
  seen.add(e);
  return [e, ...(e.errors ?? []).flatMap((x: unknown) => chain(x, seen)), ...chain(e.cause, seen)];
}

export function failure(e: any, lost = "upstream_unavailable"): Error {
  if (OURS.has(e?.code)) return e.code === "upstream_unavailable" ? fail(lost, e.message) : e;
  const all = chain(e);
  for (const x of all) if (REFUSED[x.apiId]) return fail(REFUSED[x.apiId]!, x.message);
  const unknown = all.find((x) => /^Unknown topic/.test(x.message));
  if (unknown) return fail("not_found", unknown.message);
  const auth = all.find((x) => x.code === "PLT_KFK_AUTHENTICATION");
  if (auth) return fail("unauthorized", auth.message);
  const tls = all.find((x) => /certificate/i.test(x.message ?? ""));
  if (tls) return new Error(`the kafka connection's TLS failed (${tls.message}): set its ca field, or tls to no-verify`);
  if (!String(e?.code).startsWith("PLT_KFK_")) return e; // a bug: an unexpected 500
  const deepest = all.at(-1);
  return fail(lost, `Kafka did not answer (${deepest?.apiId ?? deepest?.code ?? e.code})`);
}

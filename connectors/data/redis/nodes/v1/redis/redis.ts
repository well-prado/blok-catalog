// Shared by the redis nodes (ejected with them): one Bun RedisClient per URL for the worker's life (it pipelines the
// requests a Bun worker runs at once), and its failures mapped to the contracts' error codes, never carrying the URL.
import { RedisClient } from "bun";

export type Ctx = { stepStarts?: number | null; connections?: { redis?: { url?: string } } };

const CONNECT_TIMEOUT_MS = 5_000;
// Replies that say "not now" (loading, a busy script, a failover): a retry may succeed.
const TRANSIENT = /^(LOADING|BUSY|TRYAGAIN|MASTERDOWN|READONLY|CLUSTERDOWN)\b/;
const clients = new Map<string, RedisClient>();

// The client does not reconnect by itself (Bun's retries would hold a step for ~30 s): a closed client leaves the map,
// and the next call opens a new one.
export function client(ctx: Ctx) {
  const url = ctx.connections?.redis?.url;
  if (!url) throw new Error("the redis connection has no url field");
  let redis = clients.get(url);
  if (!redis) {
    try {
      redis = new RedisClient(url, { autoReconnect: false, connectionTimeout: CONNECT_TIMEOUT_MS });
    } catch {
      // Never the client's message: a URL it cannot read may still hold the password.
      throw new Error("the redis connection's url is not a redis://, rediss://, valkey:// or valkeys:// URL");
    }
    const mine = redis;
    redis.onclose = () => void (clients.get(url) === mine && clients.delete(url));
    clients.set(url, redis);
  }
  return redis;
}

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });

// A Redis failure as a declared error code. Anything else (a bug) is rethrown as it is: an unexpected 500.
export function failure(e: any): Error {
  const code = typeof e?.code === "string" ? e.code : "";
  if (code === "ERR_REDIS_AUTHENTICATION_FAILED") return coded("redis_refused", e.message);
  if (code === "ERR_REDIS_SERVER_ERROR") return coded(TRANSIENT.test(e.message) ? "redis_unreachable" : "redis_refused", e.message);
  if (code.startsWith("ERR_REDIS_")) return coded("redis_unreachable", `Redis did not answer (${code})`);
  return e;
}

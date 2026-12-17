// Shared by the mongodb nodes (ejected with them): one MongoClient per connection string for the worker's life (it
// pools connections and is safe to share across the requests a Bun worker runs at once), Extended JSON in and out, and
// the driver's failures mapped to the contracts' error codes, never carrying the connection string.
import { BSON, MongoClient, MongoError, MongoNetworkError, MongoServerError, MongoServerSelectionError } from "mongodb";

export type Ctx = {
  stepKey?: string | null;
  stepStarts?: number | null;
  connections?: { mongodb?: { uri?: string; database?: string } };
};

const SELECTION_TIMEOUT_MS = 5_000;
// Server codes that say "not now" (failover, shutdown, a network fault seen by the server): a retry may succeed.
const TRANSIENT = new Set([6, 7, 89, 91, 189, 262, 9001, 10107, 11600, 11602, 13435, 13436]);
const clients = new Map<string, MongoClient>();

export const { EJSON } = BSON;

export function database(ctx: Ctx) {
  const conn = ctx.connections?.mongodb;
  if (!conn?.uri || !conn.database) throw new Error("the mongodb connection needs the fields uri and database");
  let client = clients.get(conn.uri);
  if (!client) {
    try {
      client = new MongoClient(conn.uri, { serverSelectionTimeoutMS: SELECTION_TIMEOUT_MS });
    } catch {
      // Never the driver's message: it can quote the connection string, password included.
      throw new Error("the mongodb connection's uri is not a mongodb:// or mongodb+srv:// connection string");
    }
    clients.set(conn.uri, client);
  }
  return client.db(conn.database);
}

const coded = (code: string, message: string) => Object.assign(new Error(message), { code });

// A driver failure as a declared error code. Anything else (a bug) is rethrown as it is: an unexpected 500.
export function failure(e: unknown): Error {
  if (e instanceof MongoNetworkError || e instanceof MongoServerSelectionError)
    return coded("mongodb_unreachable", `MongoDB did not answer (${e.name})`);
  if (e instanceof MongoServerError) {
    if (e.code === 11000) return coded("mongodb_duplicate_key", e.message);
    if (TRANSIENT.has(Number(e.code))) return coded("mongodb_unreachable", `${e.message}; a write may have happened`);
    return coded("mongodb_refused", e.message);
  }
  if (e instanceof MongoError || e instanceof BSON.BSONError) return coded("mongodb_refused", e.message);
  return e as Error;
}

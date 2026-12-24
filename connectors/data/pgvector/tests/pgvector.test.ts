// The pgvector nodes against a real Postgres 17 with pgvector in Docker (fake/server.ts).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PASSWORD, startPgvector, tableSql } from "../fake/server";
import remove from "../nodes/v1/pgvector/delete/delete";
import contract from "../nodes/v1/pgvector/query/query.contract.json";
import query from "../nodes/v1/pgvector/query/query";
import upsert from "../nodes/v1/pgvector/upsert/upsert";

let pg: Awaited<ReturnType<typeof startPgvector>>;
beforeAll(async () => void (pg = await startPgvector()), 90_000);
afterAll(() => pg?.stop());

const ctx = (url?: string) => ({ runId: "run_1", stepKey: "run_1:v", attempt: 1, stepStarts: 1, connections: { pgvector: { url: url ?? pg.conn.url } } });
let n = 0;
async function table(size = 3) {
  const name = `docs_${++n}`;
  await pg.admin.unsafe(tableSql(name, size));
  return name;
}
const code = async (p: Promise<unknown>) => {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(PASSWORD);
  return e.code;
};

test("writes, finds the nearest first, and the same id replaces its row", async () => {
  const collection = await table();
  const items = [
    { id: "x", vector: [1, 0, 0], metadata: { title: "X", n: 1, ok: true } },
    { id: "y", vector: [0, 1, 0] },
    { id: "xy", vector: [1, 1, 0], metadata: { title: "It's \"XY\"" } },
  ];
  expect(await upsert({ collection, items }, ctx())).toEqual({ upserted: 3 });
  const { matches } = await query({ collection, vector: [1, 0.1, 0], topK: 2 }, ctx());
  expect(matches.map((m) => m.id)).toEqual(["x", "xy"]);
  expect(matches[0]!.metadata).toEqual({ title: "X", n: 1, ok: true });
  expect(matches[0]!.score).toBeCloseTo(0.995, 3);
  expect(Object.keys(matches[0]!).sort()).toEqual(["id", "metadata", "score"]);

  await upsert({ collection, items: [{ id: "x", vector: [0, 0, 1], metadata: { title: "moved" } }] }, ctx());
  expect((await query({ collection: `public.${collection}`, vector: [0, 0, 1], topK: 1 }, ctx())).matches[0]).toMatchObject({ id: "x", metadata: { title: "moved" } });
  expect((await query({ collection, vector: [0, 0, 1], topK: 9 }, ctx())).matches).toHaveLength(3);
});

test("the other metrics: higher is still nearer", async () => {
  const collection = await table(2);
  await upsert({ collection, items: [{ id: "near", vector: [1, 1] }, { id: "far", vector: [5, 5] }] }, ctx());
  const l2 = await query({ collection, vector: [1, 2], topK: 2, metric: "l2" }, ctx());
  expect(l2.matches.map((m) => [m.id, m.score])).toEqual([["near", -1], ["far", -5]]);
  const inner = await query({ collection, vector: [1, 2], topK: 2, metric: "inner_product" }, ctx());
  expect(inner.matches.map((m) => [m.id, m.score])).toEqual([["far", 15], ["near", 3]]);
});

test("a filter: every key, a list matches any, a metadata list holds it", async () => {
  const collection = await table(2);
  const item = (id: string, metadata: Record<string, unknown>) => ({ id, vector: [1, 1], metadata });
  await upsert({ collection, items: [item("a", { owner: "ana", tags: ["red", "blue"] }), item("b", { owner: "bia", tags: ["red"] }), item("c", { owner: "ana", page: 2 })] }, ctx());
  const ids = async (filter: any) => (await query({ collection, vector: [1, 1], topK: 9, filter }, ctx())).matches.map((m) => m.id).sort();
  expect(await ids({ owner: "ana" })).toEqual(["a", "c"]);
  expect(await ids({ owner: "ana", tags: "red" })).toEqual(["a"]);
  expect(await ids({ owner: ["bia", "carl"] })).toEqual(["b"]);
  expect(await ids({ page: 2 })).toEqual(["c"]);
  expect(await ids({ "x' OR true --": "y" })).toEqual([]);
  expect(await ids({})).toEqual(["a", "b", "c"]);
});

test("a rare owner among many near rows is still found through the index", async () => {
  const collection = await table(2);
  const items = Array.from({ length: 1000 }, (_, i) => ({ id: `m${i}`, vector: [1, i / 1e5], metadata: { owner: "many" } }));
  await upsert({ collection, items }, ctx());
  await upsert({ collection, items: [{ id: "rare", vector: [0, 1], metadata: { owner: "one" } }] }, ctx());
  // Without the other indexes the planner has only the vector one to go by; off is pgvector 0.8's default.
  await pg.admin.unsafe(`DROP INDEX ${collection}_metadata_idx; ALTER TABLE ${collection} DROP CONSTRAINT ${collection}_pkey; ALTER DATABASE app SET enable_seqscan = off; ALTER DATABASE app SET enable_sort = off; ALTER DATABASE app SET hnsw.iterative_scan = off`);
  const own = `${pg.conn.url}?application_name=index`;
  try {
    expect((await query({ collection, vector: [1, 0], topK: 3, filter: { owner: "one" } }, ctx(own))).matches.map((m) => m.id)).toEqual(["rare"]);
  } finally {
    await pg.admin.unsafe("ALTER DATABASE app RESET ALL");
  }
});

test("deletes by ids or by filter, once", async () => {
  const collection = await table(1);
  await upsert({ collection, items: ["a", "b", "c", "d"].map((id) => ({ id, vector: [1], metadata: { doc: id < "c" ? "1" : "2" } })) }, ctx());
  expect(await remove({ collection, filter: { doc: "1" } }, ctx())).toEqual({ deleted: 2 });
  expect(await remove({ collection, ids: ["c", "zz"] }, ctx())).toEqual({ deleted: 1 });
  expect(await remove({ collection, ids: ["c"] }, ctx())).toEqual({ deleted: 0 });
  expect(await code(remove({ collection, ids: ["d"], filter: { doc: "2" } }, ctx()))).toBe("invalid_input");
  expect(await code(remove({ collection, filter: {} }, ctx()))).toBe("invalid_input");
});

describe("what goes wrong", () => {
  test("another size of vector, a table that is not there, a name that is not one", async () => {
    const collection = await table(3);
    expect(await code(query({ collection, vector: [1, 2], topK: 1 }, ctx()))).toBe("invalid_input");
    expect(await code(upsert({ collection, items: [{ id: "a", vector: [1] }] }, ctx()))).toBe("invalid_input");
    expect(await code(query({ collection: "nope", vector: [1], topK: 1 }, ctx()))).toBe("not_found");
    expect(await code(query({ collection: 'a"; DROP TABLE x', vector: [1], topK: 1 }, ctx()))).toBe("invalid_input");
  });

  test("a wrong password, no right to the table, nothing listening", async () => {
    const collection = await table(1);
    await pg.admin.unsafe("CREATE ROLE guest LOGIN PASSWORD 'guest-pw'");
    expect(await code(query({ collection, vector: [1], topK: 1 }, ctx(pg.conn.url.replace(PASSWORD, "wrong-pw"))))).toBe("unauthorized");
    expect(await code(query({ collection, vector: [1], topK: 1 }, ctx(pg.conn.url.replace(`postgres:${PASSWORD}`, "guest:guest-pw"))))).toBe("forbidden");
    expect(await code(query({ collection, vector: [1], topK: 1 }, ctx("postgres://u:p@127.0.0.1:1/x")))).toBe("upstream_unavailable");
  });

  test("a dropped connection: the next call connects again; no url: a configuration error", async () => {
    const collection = await table(1);
    await query({ collection, vector: [1], topK: 1 }, ctx());
    await pg.admin.unsafe("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE pid <> pg_backend_pid() AND datname = 'app'");
    await Bun.sleep(100);
    expect((await query({ collection, vector: [1], topK: 1 }, ctx())).matches).toEqual([]);
    const e: any = await query({ collection, vector: [1], topK: 1 }, { connections: { pgvector: {} } }).catch((e) => e);
    expect(e.code).toBeUndefined();
  });
});

// The mongodb nodes against a real mongo:7 in Docker (fake/server.ts): one test per behaviour the contracts promise.
// One container serves the whole file; each test works in its own collection.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BSON, ObjectId, type MongoClient } from "mongodb";
import { PASSWORD, startMongo } from "../fake/server";
import findContract from "../nodes/v1/mongodb/find/find.contract.json";
import insertContract from "../nodes/v1/mongodb/insert-one/insert-one.contract.json";
import updateContract from "../nodes/v1/mongodb/update-one/update-one.contract.json";
import find from "../nodes/v1/mongodb/find/find";
import insertOne from "../nodes/v1/mongodb/insert-one/insert-one";
import updateOne from "../nodes/v1/mongodb/update-one/update-one";
import deleteDocuments from "../nodes/v1/mongodb/delete-documents/delete-documents";
import deleteDocumentsContract from "../nodes/v1/mongodb/delete-documents/delete-documents.contract.json";
import countDocuments from "../nodes/v1/mongodb/count-documents/count-documents";
import countDocumentsContract from "../nodes/v1/mongodb/count-documents/count-documents.contract.json";
import aggregate from "../nodes/v1/mongodb/aggregate/aggregate";
import aggregateContract from "../nodes/v1/mongodb/aggregate/aggregate.contract.json";

let mongo: Awaited<ReturnType<typeof startMongo>>;
let client: MongoClient;
beforeAll(async () => {
  mongo = await startMongo();
  client = mongo.client;
}, 90_000);
afterAll(() => mongo?.stop());

let n = 0;
const fresh = () => `c${++n}`; // a collection of its own for each test
const col = (name: string) => client.db(mongo.database).collection<any>(name);

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:save",
  attempt: 1,
  stepStarts: 1,
  connections: { mongodb: { uri: mongo.uri, database: mongo.database } },
  ...over,
});

// The thrown error, checked for a declared code and for never carrying the connection string or its password.
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(PASSWORD);
  expect(String(e.message)).not.toContain("secret-pw");
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

describe("mongodb/find@1", () => {
  test("filter, projection, sort and limit; documents in relaxed Extended JSON", async () => {
    const c = fresh();
    const id = new ObjectId();
    await col(c).insertMany([
      { _id: id, name: "ana", age: 30, at: new Date("2026-01-02T03:04:05Z") },
      { name: "bia", age: 20 },
      { name: "caio", age: 40 },
      { name: "duda", age: 10 },
    ]);
    const out = await find(
      { collection: c, filter: { age: { $gte: 20 } }, projection: { name: 1, age: 1, at: 1 }, sort: { age: -1 }, limit: 2 },
      ctx(),
    );
    fitsContract(out, findContract);
    expect(out.docs.map((d: any) => d.name)).toEqual(["caio", "ana"]);
    expect(out.docs[1]).toEqual({ _id: { $oid: id.toHexString() }, name: "ana", age: 30, at: { $date: "2026-01-02T03:04:05Z" } });
  });

  test("an Extended JSON filter matches the typed values", async () => {
    const c = fresh();
    const id = new ObjectId();
    await col(c).insertMany([{ _id: id, at: new Date("2026-05-01T00:00:00Z") }, { at: new Date("2025-01-01T00:00:00Z") }]);
    const byId = await find({ collection: c, filter: { _id: { $oid: id.toHexString() } } }, ctx());
    expect(byId.docs).toHaveLength(1);
    const byDate = await find({ collection: c, filter: { at: { $gt: { $date: "2026-01-01T00:00:00Z" } } } }, ctx());
    expect(byDate.docs.map((d: any) => d._id)).toEqual([{ $oid: id.toHexString() }]);
  });

  test("no filter and no limit: every document, at most 100", async () => {
    const c = fresh();
    await col(c).insertMany(Array.from({ length: 120 }, (_, i) => ({ i })));
    expect((await find({ collection: c }, ctx())).docs).toHaveLength(100);
    expect(await find({ collection: fresh() }, ctx())).toEqual({ docs: [] });
  });

  test("an unknown operator: invalid_input, in MongoDB's words", async () => {
    const e = await failure(find({ collection: fresh(), filter: { $bad: 1 } }, ctx()), findContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("unknown top level operator");
  });

  test("a wrong password: unauthorized, and the message does not carry it", async () => {
    const wrong = { mongodb: { uri: mongo.uri.replace(PASSWORD, "secret-pw"), database: mongo.database } };
    const e = await failure(find({ collection: fresh() }, ctx({ connections: wrong })), findContract);
    expect(e).toMatchObject({ code: "unauthorized", message: "Authentication failed." });
  });

  test("nothing listening: upstream_unavailable, and the message does not carry the uri", async () => {
    const down = { mongodb: { uri: "mongodb://blok:secret-pw@127.0.0.1:1/", database: "x" } };
    const e = await failure(find({ collection: "c" }, ctx({ connections: down })), findContract);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).not.toContain("127.0.0.1:1");
  }, 15_000);

  test("a connection without uri or database: a configuration error, not a business one", async () => {
    for (const conn of [{ database: "x" }, { uri: mongo.uri }]) {
      const e: any = await find({ collection: "c" }, ctx({ connections: { mongodb: conn } })).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined(); // an unexpected 500
    }
  });

  test("a uri that is no connection string: a configuration error that does not echo it", async () => {
    const bad = { mongodb: { uri: "postgres://blok:secret-pw@db/x", database: "x" } };
    const e: any = await find({ collection: "c" }, ctx({ connections: bad })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(e.message).not.toContain("secret-pw");
  });
});

describe("mongodb/insert-one@1", () => {
  test("inserts the Extended JSON document with typed values and answers its ObjectId", async () => {
    const c = fresh();
    const out = await insertOne({ collection: c, document: { name: "ana", at: { $date: "2026-01-02T00:00:00Z" } } }, ctx());
    fitsContract(out, insertContract);
    expect(out.status).toBe("inserted");
    const [doc] = await col(c).find().toArray();
    expect(out.insertedId).toEqual({ $oid: doc._id.toHexString() });
    expect(doc.at).toBeInstanceOf(Date);
  });

  test("idempotent: the step key is the _id, and a replayed step inserts nothing twice", async () => {
    const c = fresh();
    const first = await insertOne({ collection: c, document: { name: "ana" }, idempotent: true }, ctx());
    expect(first).toEqual({ status: "inserted", insertedId: "run_1:save" });
    const replay = await insertOne({ collection: c, document: { name: "ana" }, idempotent: true }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(replay).toEqual(first);
    expect(await col(c).find().toArray()).toEqual([{ _id: "run_1:save", name: "ana" }]);
  });

  test("idempotent with its own _id: that _id, and a later start answers maybe_inserted", async () => {
    const c = fresh();
    const out = await insertOne({ collection: c, document: { _id: "order-7" }, idempotent: true }, ctx());
    expect(out).toEqual({ status: "inserted", insertedId: "order-7" });
    const again = await insertOne({ collection: c, document: { _id: "order-7" }, idempotent: true }, ctx({ stepStarts: 2 }));
    expect(again).toEqual({ status: "maybe_inserted" });
  });

  test("idempotent outside a run (no step key): an ordinary insert", async () => {
    const out = await insertOne({ collection: fresh(), document: { a: 1 }, idempotent: true }, ctx({ stepKey: null, stepStarts: null }));
    expect(out.insertedId).toHaveProperty("$oid");
  });

  test("a step that started before, not idempotent: inserts nothing and answers maybe_inserted", async () => {
    const c = fresh();
    const out = await insertOne({ collection: c, document: { a: 1 } }, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_inserted" });
    fitsContract(out, insertContract);
    expect(await col(c).countDocuments()).toBe(0);
  });

  test("a taken unique key: conflict", async () => {
    const c = fresh();
    await col(c).createIndex({ email: 1 }, { unique: true });
    await col(c).insertOne({ email: "a@x" });
    const e = await failure(insertOne({ collection: c, document: { email: "a@x" }, idempotent: true }, ctx()), insertContract);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("email_1");
  });

  test("a document the collection's validator refuses: invalid_input", async () => {
    const c = fresh();
    await client.db(mongo.database).createCollection(c, { validator: { $jsonSchema: { required: ["name"] } } });
    const e = await failure(insertOne({ collection: c, document: { other: 1 } }, ctx()), insertContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Document failed validation" });
  });

  test("Extended JSON it cannot read: invalid_input", async () => {
    const e = await failure(insertOne({ collection: fresh(), document: { _id: { $oid: "not-hex" } } }, ctx()), insertContract);
    expect(e.code).toBe("invalid_input");
  });
});

describe("mongodb/update-one@1", () => {
  test("updates the first match and answers matched and modified", async () => {
    const c = fresh();
    const { insertedId } = await col(c).insertOne({ name: "ana", n: 1 });
    const out = await updateOne(
      { collection: c, filter: { _id: BSON.EJSON.serialize(insertedId) }, update: { $inc: { n: 2 }, $set: { at: { $date: "2026-01-01T00:00:00Z" } } } },
      ctx(),
    );
    expect(out).toEqual({ status: "applied", matched: 1, modified: 1 });
    fitsContract(out, updateContract);
    const doc = await col(c).findOne({ _id: insertedId });
    expect(doc.n).toBe(3);
    expect(doc.at).toBeInstanceOf(Date);
  });

  test("nothing matches: applied, matched 0", async () => {
    const out = await updateOne({ collection: fresh(), filter: { name: "nobody" }, update: { $set: { a: 1 } } }, ctx());
    expect(out).toEqual({ status: "applied", matched: 0, modified: 0 });
  });

  test("upsert: inserts when nothing matches and answers the upsertedId", async () => {
    const c = fresh();
    const out = await updateOne({ collection: c, filter: { email: "a@x" }, update: { $set: { name: "ana" } }, upsert: true }, ctx());
    const doc = await col(c).findOne({ email: "a@x" });
    expect(out).toEqual({ status: "applied", matched: 0, modified: 0, upsertedId: { $oid: doc._id.toHexString() } });
    fitsContract(out, updateContract);
  });

  test("a step that started before changes nothing and answers maybe_applied", async () => {
    const c = fresh();
    await col(c).insertOne({ name: "ana", n: 1 });
    const out = await updateOne({ collection: c, filter: { name: "ana" }, update: { $inc: { n: 1 } } }, ctx({ stepStarts: 2 }));
    expect(out).toEqual({ status: "maybe_applied" });
    expect((await col(c).findOne({ name: "ana" })).n).toBe(1);
  });

  test("a replacement document instead of operators: invalid_input", async () => {
    const e = await failure(updateOne({ collection: fresh(), filter: {}, update: { name: "x" } }, ctx()), updateContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Update document requires atomic operators" });
  });

  test("$inc on a string: invalid_input", async () => {
    const c = fresh();
    await col(c).insertOne({ name: "ana" });
    const e = await failure(updateOne({ collection: c, filter: {}, update: { $inc: { name: 1 } } }, ctx()), updateContract);
    expect(e.code).toBe("invalid_input");
  });

  test("an upsert onto a taken unique key: conflict", async () => {
    const c = fresh();
    await col(c).createIndex({ email: 1 }, { unique: true });
    await col(c).insertOne({ email: "a@x", name: "ana" });
    const e = await failure(
      updateOne({ collection: c, filter: { name: "bia" }, update: { $set: { email: "a@x" } }, upsert: true }, ctx()),
      updateContract,
    );
    expect(e.code).toBe("conflict");
  });
});

describe("mongodb/delete-documents@1", () => {
  test("every match, or only the first; a step that started before takes no second one", async () => {
    const c = fresh();
    await col(c).insertMany([{ a: 1 }, { a: 1 }, { a: 1 }, { a: 2 }]);
    expect(await deleteDocuments({ collection: c, filter: { a: 1 }, onlyFirst: true }, ctx())).toEqual({ deleted: 1 });
    expect(await deleteDocuments({ collection: c, filter: { a: 1 }, onlyFirst: true }, ctx({ stepStarts: 2 }))).toEqual({ deleted: 0 });
    const out = await deleteDocuments({ collection: c, filter: { a: 1 } }, ctx());
    expect(out).toEqual({ deleted: 2 });
    fitsContract(out, deleteDocumentsContract);
    expect(await col(c).countDocuments()).toBe(1);
  });

  test("an empty filter deletes nothing unless everything is true", async () => {
    const c = fresh();
    await col(c).insertMany([{ a: 1 }, { a: 2 }]);
    expect((await failure(deleteDocuments({ collection: c, filter: {} }, ctx()), deleteDocumentsContract)).code).toBe("invalid_input");
    expect(await deleteDocuments({ collection: c, filter: {}, everything: true }, ctx())).toEqual({ deleted: 2 });
  });
});

describe("mongodb/count-documents@1 and mongodb/aggregate@1", () => {
  test("counts what matches", async () => {
    const c = fresh();
    await col(c).insertMany([{ a: 1 }, { a: 2 }, { a: 3 }]);
    const out = await countDocuments({ collection: c, filter: { a: { $gt: 1 } } }, ctx());
    expect(out).toEqual({ count: 2 });
    fitsContract(out, countDocumentsContract);
    expect(await countDocuments({ collection: c }, ctx())).toEqual({ count: 3 });
  });

  test("groups, with typed values in the stages, at most limit documents", async () => {
    const c = fresh();
    await col(c).insertMany([
      { owner: "ana", cents: 5, at: new Date("2026-02-01") },
      { owner: "ana", cents: 7, at: new Date("2026-02-01") },
      { owner: "bia", cents: 1, at: new Date("2025-02-01") },
    ]);
    const pipeline = [{ $match: { at: { $gt: { $date: "2026-01-01T00:00:00Z" } } } }, { $group: { _id: "$owner", cents: { $sum: "$cents" } } }];
    const out = await aggregate({ collection: c, pipeline }, ctx());
    expect(out).toEqual({ docs: [{ _id: "ana", cents: 12 }] });
    fitsContract(out, aggregateContract);
    expect((await aggregate({ collection: c, pipeline: [{ $match: {} }], limit: 2 }, ctx())).docs).toHaveLength(2);
  });

  test("a stage that writes, or one MongoDB does not know: invalid_input", async () => {
    const c = fresh();
    expect((await failure(aggregate({ collection: c, pipeline: [{ $out: "x" }] }, ctx()), aggregateContract)).code).toBe("invalid_input");
    expect((await failure(aggregate({ collection: c, pipeline: [{ $bad: 1 }] }, ctx()), aggregateContract)).code).toBe("invalid_input");
  });
});

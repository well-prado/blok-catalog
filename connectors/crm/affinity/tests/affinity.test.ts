// The affinity nodes against the fake Affinity: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import searchPeople from "../nodes/v1/affinity/search-people/search-people";
import searchPeopleContract from "../nodes/v1/affinity/search-people/search-people.contract.json";
import createPerson from "../nodes/v1/affinity/create-person/create-person";
import createPersonContract from "../nodes/v1/affinity/create-person/create-person.contract.json";
import createNote from "../nodes/v1/affinity/create-note/create-note";
import createNoteContract from "../nodes/v1/affinity/create-note/create-note.contract.json";
import addToList from "../nodes/v1/affinity/add-to-list/add-to-list";
import addToListContract from "../nodes/v1/affinity/add-to-list/add-to-list.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-affinity-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { affinity: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("affinity/search-people@1", () => {
  const input = { term: "ada" };

  test("GET /persons: what it sends and what it answers", async () => {
    const out = await searchPeople(input as any, ctx());
    expect(out).toEqual({ people: [ { id: "38706", firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", emails: [ "ada@example.com" ] } ], cursor: null } as any);
    fits(out, searchPeopleContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/persons");
    expect(Object.fromEntries(req.query)).toEqual({ term: "ada", page_size: "100" });
  });
});

describe("affinity/create-person@1", () => {
  const input = { firstName: "Ada", lastName: "Lovelace", emails: [ "ada@example.com" ] };

  test("POST /persons: what it sends and what it answers", async () => {
    const out = await createPerson(input as any, ctx());
    expect(out).toEqual({ status: "created", person: { id: "38706", firstName: "Ada", lastName: "Lovelace", email: "ada@example.com", emails: [ "ada@example.com" ] } } as any);
    fits(out, createPersonContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/persons");
    expect(req.body).toEqual({ first_name: "Ada", last_name: "Lovelace", emails: [ "ada@example.com" ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createPerson(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createPersonContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("affinity/create-note@1", () => {
  const input = { content: "Lunch", personIds: [ 38706 ] };

  test("POST /notes: what it sends and what it answers", async () => {
    const out = await createNote(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "22985" } as any);
    fits(out, createNoteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/notes");
    expect(req.body).toEqual({ content: "Lunch", person_ids: [ 38706 ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createNote(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createNoteContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("affinity/add-to-list@1", () => {
  const input = { listId: "450", entityId: 38706 };

  test("POST /lists/450/list-entries: what it sends and what it answers", async () => {
    const out = await addToList(input as any, ctx());
    expect(out).toEqual({ status: "created", entryId: "56517" } as any);
    fits(out, addToListContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/lists/450/list-entries");
    expect(req.body).toEqual({ entity_id: 38706 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await addToList(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, addToListContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [searchPeople, { term: "ada" }, searchPeopleContract, "/persons"],
  [createPerson, { firstName: "Ada", lastName: "Lovelace", emails: [ "ada@example.com" ] }, createPersonContract, "/persons"],
  [createNote, { content: "Lunch", personIds: [ 38706 ] }, createNoteContract, "/notes"],
  [addToList, { listId: "450", entityId: 38706 }, addToListContract, "/lists/450/list-entries"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { affinity: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

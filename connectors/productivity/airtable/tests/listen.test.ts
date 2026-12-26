// airtable/listen@1 against a table that reads the formula it is asked with.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { promises, startHost } from "../../../../kit/listen";
import contract from "../nodes/v1/airtable/listen/listen.contract.json";
import listen from "../nodes/v1/airtable/listen/listen";

let records: any[] = [];
const fake = startFakeHttp((req) => {
  const [, field, since] = /^IS_AFTER\((CREATED_TIME\(\)|\{Edited\}), DATETIME_PARSE\("([^"]+)"\)\)$/.exec(req.query.get("filterByFormula")!)!;
  const found = records.filter((r) => (field === "{Edited}" ? r.fields.Edited : r.createdTime) > since!);
  const from = Number(req.query.get("offset") ?? 0);
  return Response.json({ records: found.slice(from, from + 2), ...(found.length > from + 2 ? { offset: String(from + 2) } : {}) });
});
afterAll(() => fake.stop());
beforeEach(() => ((records = []), fake.reset()));

let n = 0;
const make = (over: object = {}) => {
  const now = new Date(Date.now() + ++n).toISOString();
  records.push({ id: `rec${n}`, createdTime: now, fields: { Name: "Ana", Edited: now }, ...over });
  return `rec${n}`;
};
const host = (input: object = {}) => startHost(listen, { baseId: "app1", table: "Contacts", ...input }, { airtable: { token: "fake-token", apiBase: fake.url } });
promises("airtable/listen", () => ({ fake, host: host(), add: () => make() }), "/v0/app1/Contacts", contract);

test("the body; many come oldest first whatever order Airtable gives", async () => {
  const h = host({ view: "All" });
  await h.look();
  const ids = [make(), make(), make()];
  records.reverse();
  expect((await h.look()).map((m) => m.id)).toEqual(ids);
  expect(h.stored[0]!.value).toEqual({ id: ids[0], createdTime: expect.any(String), fields: { Name: "Ana", Edited: expect.any(String) } });
  expect(fake.requests[0]!.query.get("view")).toBe("All");
});

test("modifiedField: each change of a record, old ones too", async () => {
  const h = host({ modifiedField: "Edited" });
  await h.look();
  const edited = new Date().toISOString();
  records.push({ id: "old", createdTime: "2020-01-01T00:00:00.000Z", fields: { Edited: edited } });
  expect((await h.look()).map((m) => m.id)).toEqual([`old:${edited}`]);
  const again = new Date(Date.now() + 5).toISOString();
  records[0].fields.Edited = again;
  expect((await h.look()).map((m) => m.id)).toEqual([`old:${again}`]);
});

test("a modifiedField with braces is refused before any call", async () => {
  const e: any = await host({ modifiedField: "a}, 1), OR(1" }).look().catch((e) => e);
  expect(e.code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

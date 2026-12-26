// notion/listen@1 against a database whose times are told to the minute, as Notion's are.
import { afterAll, beforeEach, expect, setSystemTime, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { promises, startHost } from "../../../../kit/listen";
import contract from "../nodes/v1/notion/listen/listen.contract.json";
import listen from "../nodes/v1/notion/listen/listen";

let pages: any[] = [];
const minute = (at = Date.now()) => new Date(Math.floor(at / 60_000) * 60_000).toISOString();
const fake = startFakeHttp((req) => {
  const since = req.body.filter.and?.[0] ?? req.body.filter;
  const stamp = since.timestamp as string;
  const found = pages.filter((p) => p[stamp] >= since[stamp].on_or_after).sort((a, b) => a[stamp].localeCompare(b[stamp]));
  const from = Number(req.body.start_cursor ?? 0);
  const more = found.length > from + 2;
  return Response.json({ results: found.slice(from, from + 2), has_more: more, next_cursor: more ? String(from + 2) : null });
});
afterAll(() => fake.stop());
beforeEach(() => ((pages = []), fake.reset()));

let n = 0;
const make = (over: object = {}) => {
  pages.push({ id: `p${++n}`, url: "https://n/x", created_time: minute(), last_edited_time: minute(), properties: { Name: { type: "title", title: [{ plain_text: "Hi" }] } }, parent: { database_id: "db1" }, ...over });
  return `p${n}`;
};
const host = (input: object = {}) => startHost(listen, { databaseId: "db1", ...input }, { notion: { token: "fake-token", apiBase: fake.url } });
// A 429 that asks for more than a few seconds is not waited for inside the call.
promises("notion/listen", () => ({ fake, host: host(), add: () => make() }), "/v1/databases/db1/query", contract);

test("the body, more pages than one, and the person's own filter", async () => {
  const filter = { property: "Status", select: { equals: "Open" } };
  const h = host({ filter });
  await h.look();
  const ids = [make(), make(), make()];
  expect((await h.look()).map((m) => m.id)).toEqual(ids);
  expect(h.stored[0]!.value).toMatchObject({ id: ids[0], title: "Hi", url: "https://n/x", archived: false, createdAt: expect.any(String) });
  expect(fake.requests[0]!.body.filter.and[1]).toEqual(filter);
});

test("changed: the edits of a minute are one run, after the minute ended, and none is missed", async () => {
  const t = Date.parse("2026-12-26T10:00:10Z");
  try {
    setSystemTime(t);
    const h = host({ on: "changed" });
    await h.look();
    const id = make();
    setSystemTime(t + 20_000);
    expect(await h.look()).toEqual([]);
    pages[0].properties = { Late: {} }; // 10:00:40, still last_edited_time 10:00
    setSystemTime(t + 60_000);
    const [got] = await h.look();
    expect(got).toMatchObject({ id: `${id}:2026-12-26T10:00:00.000Z`, value: { properties: { Late: {} } } });
    pages[0].last_edited_time = "2026-12-26T10:01:00.000Z";
    setSystemTime(t + 120_000);
    expect((await h.look()).map((m) => m.id)).toEqual([`${id}:2026-12-26T10:01:00.000Z`]);
    expect(await h.look()).toEqual([]);
  } finally {
    setSystemTime();
  }
});

// google-calendar/listen@1 against events with sync tokens that expire.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { promises, startHost } from "../../../../kit/listen";
import contract from "../nodes/v1/google-calendar/listen/listen.contract.json";
import listen from "../nodes/v1/google-calendar/listen/listen";

let log: any[] = []; // every change, oldest first; a sync token is a place in it
let expired = false;
let tooOld = false;
const PAGE = 2;
const gone = () => Response.json({ error: { code: 410, message: "Sync token is no longer valid" } }, { status: 410 });
const fake = startFakeHttp((req) => {
  const token = req.query.get("syncToken");
  const since = req.query.get("updatedMin");
  if ((token && expired) || (since && tooOld)) return gone();
  const found = token ? log.slice(Number(token)) : since ? log.filter((e) => e.updated >= since) : log;
  const from = Number(req.query.get("pageToken") ?? 0);
  const more = found.length > from + PAGE;
  return Response.json({ items: found.slice(from, from + PAGE), ...(more ? { nextPageToken: String(from + PAGE) } : { nextSyncToken: String(log.length) }) });
});
afterAll(() => fake.stop());
beforeEach(() => ((log = []), (expired = tooOld = false), fake.reset()));

let n = 0;
const change = (over: object = {}) => {
  const now = new Date(Date.now() + ++n).toISOString();
  const e = { id: `e${n}`, status: "confirmed", summary: "Talk", start: { dateTime: "2027-01-05T10:00:00Z" }, end: { dateTime: "2027-01-05T11:00:00Z" }, created: now, updated: now, htmlLink: "https://c/x", ...over };
  log.push(e);
  return e.id;
};
const host = (input: object = {}) => startHost(listen, input, { calendar: { accessToken: "fake-token", apiBase: fake.url } });
promises("google-calendar/listen", () => ({ fake, host: host(), add: () => change() }), "/calendar/v3/calendars/primary/events", contract);

test("created: not an old event that changed, nor a cancelled one; changed: all of them", async () => {
  const [made, all] = [host(), host({ on: "changed" })];
  await Promise.all([made.look(), all.look()]);
  const id = change();
  change({ id: "old", created: "2020-01-01T00:00:00Z", updated: "2099-01-01T00:00:00Z" });
  log.push({ id: "bye", status: "cancelled", updated: "2099-01-02T00:00:00Z" });
  await Promise.all([made.drain(), all.drain()]);
  expect(made.ids()).toEqual([id]);
  expect(made.stored[0]!.value).toMatchObject({ id, summary: "Talk", start: "2027-01-05T10:00:00Z", allDay: false, attendees: [] });
  expect(all.ids()).toEqual([`${id}:${log[0].updated}`, "old:2099-01-01T00:00:00Z", "bye:2099-01-02T00:00:00Z"]);
});

test("an expired sync token: it says so and asks for what was updated since the last look", async () => {
  const h = host();
  await h.look();
  const ids = [change(), change(), change()];
  expired = true;
  await h.look();
  expired = false;
  await h.drain();
  expect(h.ids()).toEqual(ids);
  expect(h.warned).toHaveLength(1);
});

test("also too long ago for that: it starts from now", async () => {
  const h = host();
  await h.look();
  change();
  expired = tooOld = true;
  await h.look();
  expired = tooOld = false;
  const id = change();
  await h.drain();
  expect(h.ids()).toContain(id);
  expect(h.warned).toHaveLength(2);
});

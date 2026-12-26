// gmail/listen@1 against a mailbox with a history of its own (users.history.list, messages.list, messages.get).
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { promises, startHost } from "../../../../kit/listen";
import contract from "../nodes/v1/gmail/listen/listen.contract.json";
import listen from "../nodes/v1/gmail/listen/listen";

type Mail = { id: string; at: number; historyId: number; gone?: boolean };
let mails: Mail[] = [];
let kept = 0; // the oldest history Gmail still has
const PAGE = 2;

const fake = startFakeHttp((req) => {
  const path = req.path.replace("/gmail/v1/users/me", "");
  const newest = mails.at(-1)?.historyId ?? 1000;
  if (path === "/profile") return Response.json({ historyId: String(newest) });
  if (path === "/history") {
    const since = Number(req.query.get("startHistoryId"));
    if (since < kept) return Response.json({ error: { code: 404, message: "Requested entity was not found." } }, { status: 404 });
    const found = mails.filter((m) => m.historyId > since);
    const page = found.slice(0, PAGE);
    return Response.json({
      ...(page.length ? { history: page.map((m) => ({ id: String(m.historyId), messagesAdded: [{ message: { id: m.id, threadId: "t", labelIds: ["INBOX"] } }] })) } : {}),
      historyId: String(newest), ...(found.length > PAGE ? { nextPageToken: "more" } : {}),
    });
  }
  if (path === "/messages") {
    const after = Number(/^after:(\d+)$/.exec(req.query.get("q")!)![1]) * 1000;
    const from = Number(req.query.get("pageToken") ?? 0);
    const found = mails.filter((m) => m.at >= after).reverse();
    return Response.json({ messages: found.slice(from, from + PAGE).map(({ id }) => ({ id, threadId: "t" })), ...(found.length > from + PAGE ? { nextPageToken: String(from + PAGE) } : {}) });
  }
  const mail = mails.find((m) => path === `/messages/${m.id}` && !m.gone);
  if (!mail) return Response.json({ error: { code: 404, message: "Requested entity was not found." } }, { status: 404 });
  const headers = [{ name: "From", value: "Ana <ana@x.test>" }, { name: "To", value: "me@x.test" }, { name: "Subject", value: `Hi ${mail.id}` }];
  return Response.json({ id: mail.id, threadId: "t", labelIds: ["INBOX", "UNREAD"], snippet: "hello", internalDate: String(mail.at), payload: { headers } });
});
afterAll(() => fake.stop());
beforeEach(() => ((mails = []), (kept = 0), fake.reset()));

const add = (over: Partial<Mail> = {}) => {
  const n = mails.length + 1;
  mails.push({ id: `m${n}`, at: Date.now(), historyId: 1000 + n * 7, ...over });
  return `m${n}`;
};
const host = () => startHost(listen, {}, { gmail: { accessToken: "fake-token", apiBase: fake.url } });

promises("gmail/listen", () => ({ fake, host: host(), add }), "/gmail/v1/users/me/history", contract);

test("the body, the calls it makes, and a message deleted before it was read", async () => {
  const h = host();
  await h.look();
  add();
  add({ gone: true });
  const [got, ...rest] = await h.look();
  expect(rest).toEqual([]);
  expect(got!.value).toEqual({ id: "m1", threadId: "t", from: "Ana <ana@x.test>", to: "me@x.test", subject: "Hi m1", receivedAt: new Date(mails[0]!.at).toISOString(), snippet: "hello", labelIds: ["INBOX", "UNREAD"] });
  const read = fake.requestsTo("/gmail/v1/users/me/messages/m1")[0]!;
  expect([read.query.get("format"), read.query.getAll("metadataHeaders")]).toEqual(["metadata", ["From", "To", "Subject"]]);
});

test("many at once come a page at a time, each page kept", async () => {
  const h = host();
  await h.look();
  const ids = [1, 2, 3, 4, 5].map(() => add());
  expect((await h.look()).map((m) => m.id)).toEqual(ids.slice(0, 2));
  await h.drain();
  expect(h.ids()).toEqual(ids);
});

test("a history Gmail no longer keeps: it says so and searches from the last look on", async () => {
  const h = host();
  add({ at: Date.now() - 86_400_000 });
  await h.look();
  const ids = [add(), add(), add()];
  kept = 1_000_000;
  h.cursor.state.historyId = "5";
  fake.script({ path: "/gmail/v1/users/me/profile", body: { historyId: "1000000" } });
  await h.look();
  await h.look();
  kept = 0;
  await h.drain();
  expect(h.ids().sort()).toEqual(ids);
  expect(h.warned).toHaveLength(1);
});

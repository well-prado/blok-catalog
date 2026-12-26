// msgraph/listen-mail@1 against a folder asked by time, and msgraph/listen-files@1 against a drive's delta.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { promises, startHost } from "../../../../kit/listen";
import mailContract from "../nodes/v1/msgraph/listen-mail/listen-mail.contract.json";
import filesContract from "../nodes/v1/msgraph/listen-files/listen-files.contract.json";
import listenMail from "../nodes/v1/msgraph/listen-mail/listen-mail";
import listenFiles from "../nodes/v1/msgraph/listen-files/listen-files";

let mails: { id: string; at: number }[] = [];
let log: any[] = []; // every change of the drive, oldest first; a delta token is a place in it
let expired = false;
const PAGE = 2;
const fake = startFakeHttp((req) => {
  const at = (path: string, q: Record<string, string>) => `${fake.url}${path}?${new URLSearchParams(q)}`;
  if (req.path.endsWith("/messages")) {
    const since = Date.parse(/^receivedDateTime ge (\S+)$/.exec(req.query.get("$filter")!)![1]!);
    const from = Number(req.query.get("$skip") ?? 0);
    const found = mails.filter((m) => m.at >= since);
    return Response.json({
      value: found.slice(from, from + PAGE).map((m) => ({ id: m.id, conversationId: "c", subject: "Hi", from: { emailAddress: { address: "ana@x.test" } }, toRecipients: [{ emailAddress: { address: "me@x.test" } }], receivedDateTime: new Date(m.at).toISOString(), bodyPreview: "hello", hasAttachments: true })),
      ...(found.length > from + PAGE ? { "@odata.nextLink": at(req.path, { ...Object.fromEntries(req.query), $skip: String(from + PAGE) }) } : {}),
    });
  }
  if (req.path === "/v1.0/me/drive/root:/In%20box:") return Response.json({ id: "inbox", folder: {} });
  if (req.path === "/v1.0/me/drive/root:/a.pdf:") return Response.json({ id: "a", file: {} });
  const token = req.query.get("token");
  if (token === "latest") return Response.json({ value: [], "@odata.deltaLink": at(req.path, { token: String(log.length) }) });
  if (token && expired) return Response.json({ error: { code: "resyncRequired", message: "Resync required" } }, { status: 410 });
  const from = Number(token ?? 0);
  return Response.json({ value: log.slice(from, from + PAGE), [log.length > from + PAGE ? "@odata.nextLink" : "@odata.deltaLink"]: at(req.path, { token: String(Math.min(from + PAGE, log.length)) }) });
});
afterAll(() => fake.stop());
beforeEach(() => ((mails = []), (log = []), (expired = false), fake.reset()));
const connections = { msgraph: { accessToken: "fake-token", apiBase: fake.url } };

let n = 0;
describe("msgraph/listen-mail@1", () => {
  const add = (at = Date.now()) => (mails.push({ id: `m${++n}`, at }), `m${n}`);
  const host = () => startHost(listenMail, {}, connections);
  promises("msgraph/listen-mail", () => ({ fake, host: host(), add }), "/v1.0/me/mailFolders/inbox/messages", mailContract);

  test("the body, ids that survive a move, and a message that shows up minutes late", async () => {
    const h = host();
    await h.look();
    const late = add(Date.now() - 5 * 60_000);
    add();
    const last = add();
    expect((await h.look()).map((m) => m.id)).toEqual([late, `m${n - 1}`, last]);
    expect(h.stored[0]!.value).toEqual({ id: late, conversationId: "c", subject: "Hi", from: "ana@x.test", to: ["me@x.test"], receivedAt: expect.any(String), preview: "hello", hasAttachments: true });
    for (const r of fake.requests) expect(r.headers.get("prefer")).toBe('IdType="ImmutableId"');
  });
});

describe("msgraph/listen-files@1", () => {
  const change = (over: object = {}) => {
    const now = new Date().toISOString();
    const f = { id: `f${++n}`, name: "a.pdf", size: 12, file: { mimeType: "application/pdf" }, parentReference: { id: "inbox", driveId: "d" }, webUrl: "https://o/x", createdDateTime: now, lastModifiedDateTime: now, eTag: "1", ...over };
    log.push(f);
    return f.id;
  };
  const host = (input: object = {}) => startHost(listenFiles, input, connections);
  promises("msgraph/listen-files", () => ({ fake, host: host(), add: () => change() }), "/v1.0/me/drive/root/delta", filesContract);

  test("new files of a folder: not an old one, a folder, a deleted one, or one elsewhere", async () => {
    const h = host({ folder: "In box" });
    await h.look();
    const id = change();
    change({ id: "old", createdDateTime: "2020-01-01T00:00:00Z" });
    change({ file: undefined, folder: {} });
    change({ deleted: {} });
    change({ parentReference: { id: "other" } });
    change({ id, eTag: "2" });
    await h.drain();
    expect(h.stored).toEqual([{ id, value: { id, driveId: "d", name: "a.pdf", size: 12, mimeType: "application/pdf", url: "https://o/x", createdAt: expect.any(String), modifiedAt: expect.any(String) } }]);
    const e: any = await host({ folder: "a.pdf" }).look().catch((e) => e);
    expect(e.code).toBe("invalid_input");
  });

  test("changed: every version of a file", async () => {
    const h = host({ on: "changed" });
    await h.look();
    change({ id: "old", createdDateTime: "2020-01-01T00:00:00Z", eTag: "7" });
    change({ id: "old", createdDateTime: "2020-01-01T00:00:00Z", eTag: "8" });
    await h.drain();
    expect(h.ids()).toEqual(["old:7", "old:8"]);
  });

  test.each(["created", "changed"])("a delta Graph no longer keeps (%s): it says so and goes through the drive for what is newer", async (on) => {
    const h = host({ on });
    const old = "2020-01-01T00:00:00Z";
    for (const id of ["o1", "o2", "o3"]) change({ id, createdDateTime: old, lastModifiedDateTime: old });
    await h.look();
    const id = change();
    expired = true;
    await h.look();
    expired = false;
    await h.drain();
    expect(h.stored.map((m) => m.value.id)).toEqual([id]);
    expect(h.warned).toHaveLength(1);
  });
});

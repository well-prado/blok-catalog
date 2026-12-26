// google-drive/listen@1 against a list of changes (changes.getStartPageToken, changes.list).
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import { promises, startHost } from "../../../../kit/listen";
import contract from "../nodes/v1/google-drive/listen/listen.contract.json";
import listen from "../nodes/v1/google-drive/listen/listen";

let changes: any[] = [];
const PAGE = 2;
const fake = startFakeHttp((req) => {
  if (req.path === "/drive/v3/changes/startPageToken") return Response.json({ startPageToken: String(changes.length) });
  const from = Number(req.query.get("pageToken"));
  const more = changes.length > from + PAGE;
  return Response.json({ changes: changes.slice(from, from + PAGE), ...(more ? { nextPageToken: String(from + PAGE) } : { newStartPageToken: String(changes.length) }) });
});
afterAll(() => fake.stop());
beforeEach(() => ((changes = []), fake.reset()));

let n = 0;
const change = (over: object = {}, removed = false) => {
  const file = { id: `f${++n}`, name: "a.pdf", mimeType: "application/pdf", size: "12", modifiedTime: "2026-12-01T00:00:00Z", createdTime: new Date().toISOString(), parents: ["inbox"], webViewLink: "https://d/x", trashed: false, version: "1", ...over };
  changes.push({ removed, fileId: file.id, ...(removed ? {} : { file }) });
  return file.id;
};
const host = (input: object = {}) => startHost(listen, input, { drive: { accessToken: "fake-token", apiBase: fake.url } });
promises("google-drive/listen", () => ({ fake, host: host(), add: () => change() }), "/drive/v3/changes", contract);

test("new files only: not an old one that changed, a folder, a trashed or removed one, or one elsewhere", async () => {
  const h = host({ folderId: "inbox" });
  await h.look();
  const id = change();
  change({ id: "old", createdTime: "2020-01-01T00:00:00Z" });
  change({ mimeType: "application/vnd.google-apps.folder" });
  change({ trashed: true });
  change({}, true);
  change({ parents: ["other"] });
  change({ id, version: "2" }); // the same file, written again
  const got = await h.drain();
  expect(got).toEqual([{ id, value: { id, name: "a.pdf", mimeType: "application/pdf", size: 12, modifiedTime: "2026-12-01T00:00:00Z", parents: ["inbox"], url: "https://d/x", trashed: false, createdTime: expect.any(String) } }]);
});

test("changed: every version of a file", async () => {
  const h = host({ on: "changed" });
  await h.look();
  change({ id: "old", createdTime: "2020-01-01T00:00:00Z", version: "7" });
  change({ id: "old", createdTime: "2020-01-01T00:00:00Z", version: "8" });
  await h.drain();
  expect(h.ids()).toEqual(["old:7", "old:8"]);
});

test("files made while nobody listened come when it does again", async () => {
  const h = host();
  await h.look();
  h.cursor.state.at -= 3 * 86_400_000;
  const id = change({ createdTime: new Date(Date.now() - 2 * 86_400_000).toISOString() });
  expect((await h.look()).map((m) => m.id)).toEqual([id]);
});

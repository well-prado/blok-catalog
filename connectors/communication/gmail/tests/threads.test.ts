// The gmail nodes against the fake Gmail: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/threads";
import getThread from "../nodes/v1/gmail/get-thread/get-thread";
import getThreadContract from "../nodes/v1/gmail/get-thread/get-thread.contract.json";
import listThreads from "../nodes/v1/gmail/list-threads/list-threads";
import listThreadsContract from "../nodes/v1/gmail/list-threads/list-threads.contract.json";
import trashMessage from "../nodes/v1/gmail/trash-message/trash-message";
import trashMessageContract from "../nodes/v1/gmail/trash-message/trash-message.contract.json";
import createLabel from "../nodes/v1/gmail/create-label/create-label";
import createLabelContract from "../nodes/v1/gmail/create-label/create-label.contract.json";
import sendDraft from "../nodes/v1/gmail/send-draft/send-draft";
import sendDraftContract from "../nodes/v1/gmail/send-draft/send-draft.contract.json";
import listNewMessages from "../nodes/v1/gmail/list-new-messages/list-new-messages";
import listNewMessagesContract from "../nodes/v1/gmail/list-new-messages/list-new-messages.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-gmail-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { gmail: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("gmail/get-thread@1", () => {
  const input = { threadId: "t1" };

  test("GET /gmail/v1/users/me/threads/t1: what it sends and what it answers", async () => {
    const out = await getThread(input as any, ctx());
    expect(out).toEqual({ threadId: "t1", subject: "Invoice", messages: [ { id: "m1", from: "ana@example.com", to: "me@example.com", date: "2026-12-01T10:00:00.000Z", text: "Olá", labelIds: [ "INBOX" ], attachments: [ { filename: "a.pdf", attachmentId: "att1", size: 3 } ] }, { id: "m2", from: "", to: "", date: "2026-12-01T10:00:01.000Z", text: "Ok, thanks", labelIds: [], attachments: [] } ] } as any);
    fits(out, getThreadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/gmail/v1/users/me/threads/t1");
    expect(Object.fromEntries(req.query)).toEqual({ format: "full" });
  });
});

describe("gmail/list-threads@1", () => {
  const input = { query: "is:unread", limit: 10 };

  test("GET /gmail/v1/users/me/threads: what it sends and what it answers", async () => {
    const out = await listThreads(input as any, ctx());
    expect(out).toEqual({ threads: [ { id: "t1", snippet: "Hello" } ], nextPageToken: null } as any);
    fits(out, listThreadsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/gmail/v1/users/me/threads");
    expect(Object.fromEntries(req.query)).toEqual({ q: "is:unread", maxResults: "10" });
  });
});

describe("gmail/trash-message@1", () => {
  const input = { messageId: "m1" };

  test("POST /gmail/v1/users/me/messages/m1/trash: what it sends and what it answers", async () => {
    const out = await trashMessage(input as any, ctx());
    expect(out).toEqual({ trashed: true } as any);
    fits(out, trashMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/gmail/v1/users/me/messages/m1/trash");
  });
});

describe("gmail/create-label@1", () => {
  const input = { name: "Leads" };

  test("POST /gmail/v1/users/me/labels: what it sends and what it answers", async () => {
    const out = await createLabel(input as any, ctx());
    expect(out).toEqual({ labelId: "Label_7", created: true } as any);
    fits(out, createLabelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/gmail/v1/users/me/labels");
    expect(req.body).toEqual({ name: "Leads", labelListVisibility: "labelShow", messageListVisibility: "show" });
  });

  test("there already: its id", async () => {
    fake.script({ path: "/gmail/v1/users/me/labels", status: 409, body: refusal(409, "Label name exists or conflicts") });
    expect(await createLabel(input, ctx())).toEqual({ labelId: "Label_3", created: false });
  });
});

describe("gmail/send-draft@1", () => {
  const input = { draftId: "d1" };

  test("POST /gmail/v1/users/me/drafts/send: what it sends and what it answers", async () => {
    const out = await sendDraft(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "m9", threadId: "t9" } as any);
    fits(out, sendDraftContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/gmail/v1/users/me/drafts/send");
    expect(req.body).toEqual({ id: "d1" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendDraft(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendDraftContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("gmail/list-new-messages@1", () => {
  const input = { historyId: "100" };

  test("GET /gmail/v1/users/me/history: what it sends and what it answers", async () => {
    const out = await listNewMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "m1", threadId: "t1" }, { id: "m2", threadId: "t2" } ], historyId: "120" } as any);
    fits(out, listNewMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/gmail/v1/users/me/history");
    expect(Object.fromEntries(req.query)).toEqual({ startHistoryId: "100", historyTypes: "messageAdded", labelId: "INBOX", pageToken: "p2" });
  });

  test("the first run: the position, no message", async () => {
    expect(await listNewMessages({}, ctx())).toEqual({ messages: [], historyId: "90" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getThread, { threadId: "t1" }, getThreadContract, "/gmail/v1/users/me/threads/t1"],
  [listThreads, { query: "is:unread", limit: 10 }, listThreadsContract, "/gmail/v1/users/me/threads"],
  [trashMessage, { messageId: "m1" }, trashMessageContract, "/gmail/v1/users/me/messages/m1/trash"],
  [createLabel, { name: "Leads" }, createLabelContract, "/gmail/v1/users/me/labels"],
  [sendDraft, { draftId: "d1" }, sendDraftContract, "/gmail/v1/users/me/drafts/send"],
  [listNewMessages, { historyId: "100" }, listNewMessagesContract, "/gmail/v1/users/me/history"],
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
    if (status === 409 && ["gmail/create-label@1"].includes(contract.id)) return; // tested above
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
    const e: any = await run(input, ctx({ connections: { gmail: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

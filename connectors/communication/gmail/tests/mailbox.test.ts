// The gmail nodes against the fake Gmail: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/mailbox";
import getMessage from "../nodes/v1/gmail/get-message/get-message";
import getMessageContract from "../nodes/v1/gmail/get-message/get-message.contract.json";
import getAttachment from "../nodes/v1/gmail/get-attachment/get-attachment";
import getAttachmentContract from "../nodes/v1/gmail/get-attachment/get-attachment.contract.json";
import reply from "../nodes/v1/gmail/reply/reply";
import replyContract from "../nodes/v1/gmail/reply/reply.contract.json";
import createDraft from "../nodes/v1/gmail/create-draft/create-draft";
import createDraftContract from "../nodes/v1/gmail/create-draft/create-draft.contract.json";
import modifyLabels from "../nodes/v1/gmail/modify-labels/modify-labels";
import modifyLabelsContract from "../nodes/v1/gmail/modify-labels/modify-labels.contract.json";
import listLabels from "../nodes/v1/gmail/list-labels/list-labels";
import listLabelsContract from "../nodes/v1/gmail/list-labels/list-labels.contract.json";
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

describe("gmail/get-message@1", () => {
  const input = { messageId: "m1" };

  test("GET /gmail/v1/users/me/messages/m1: what it sends and what it answers", async () => {
    const out = await getMessage(input as any, ctx());
    expect(out).toEqual({ id: "m1", threadId: "t1", from: "Ana <ana@example.com>", to: "me@example.com", cc: "", subject: "Invoice", date: "Tue, 1 Dec 2026 10:00:00 +0000", receivedAt: "2026-12-01T10:00:00.000Z", text: "Olá", html: "<p>Olá</p>", snippet: "Hello", labelIds: [ "INBOX", "UNREAD" ], attachments: [ { id: "att1", filename: "a.pdf", contentType: "application/pdf", size: 3 } ] } as any);
    fits(out, getMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/gmail/v1/users/me/messages/m1");
    expect(Object.fromEntries(req.query)).toEqual({ format: "full" });
  });
});

describe("gmail/get-attachment@1", () => {
  const input = { messageId: "m1", attachmentId: "att1" };

  test("GET /gmail/v1/users/me/messages/m1/attachments/att1: what it sends and what it answers", async () => {
    const out = await getAttachment(input as any, ctx());
    expect(out).toEqual({ contentBase64: "/+8B", size: 3 } as any);
    fits(out, getAttachmentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/gmail/v1/users/me/messages/m1/attachments/att1");
  });
});

describe("gmail/reply@1", () => {
  const input = { messageId: "m1", text: "Thanks" };

  test("POST /gmail/v1/users/me/messages/send: what it sends and what it answers", async () => {
    const out = await reply(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "s1", threadId: "t1", to: "Ana <ana@example.com>" } as any);
    fits(out, replyContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/gmail/v1/users/me/messages/send");
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await reply(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, replyContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("it goes in the thread, with the headers mail clients thread by", async () => {
    await reply(input, ctx());
    const { raw, threadId } = fake.requests[1]!.body;
    const sent = Buffer.from(raw, "base64url").toString();
    expect(threadId).toBe("t1");
    for (const line of ["To: Ana <ana@example.com>", "Subject: Re: Invoice", "In-Reply-To: <m1@example.com>", "References: <m1@example.com>"]) expect(sent).toContain(`${line}\r\n`);
  });

  test("neither text nor html: invalid_input, nothing sent", async () => {
    expect((await failure(reply({ messageId: "m1" }, ctx()), replyContract, conn)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(1);
  });
});

describe("gmail/create-draft@1", () => {
  const input = { to: "ana@example.com", subject: "Invoice", text: "Hi" };

  test("POST /gmail/v1/users/me/drafts: what it sends and what it answers", async () => {
    const out = await createDraft(input as any, ctx());
    expect(out).toEqual({ status: "created", draftId: "d1", messageId: "m9" } as any);
    fits(out, createDraftContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/gmail/v1/users/me/drafts");
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createDraft(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createDraftContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("an answer to a message is a draft in its thread, to whoever wrote it", async () => {
    await createDraft({ replyToMessageId: "m1", text: "Thanks" }, ctx());
    const { message } = fake.requests.at(-1)!.body;
    expect(message.threadId).toBe("t1");
    const draft = Buffer.from(message.raw, "base64url").toString();
    for (const line of ["To: Ana <ana@example.com>", "Subject: Re: Invoice", "In-Reply-To: <m1@example.com>"]) expect(draft).toContain(`${line}\r\n`);
    await createDraft({ replyToMessageId: "m1", to: "bia@example.com", subject: "Other", text: "x" }, ctx());
    const other = Buffer.from(fake.requests.at(-1)!.body.message.raw, "base64url").toString();
    for (const line of ["To: bia@example.com", "Subject: Other"]) expect(other).toContain(`${line}\r\n`);
    expect((await failure(createDraft({ to: "a@b.c", text: "x" }, ctx()), createDraftContract, conn)).code).toBe("invalid_input");
  });

  test("the draft is the whole message", async () => {
    await createDraft(input, ctx());
    expect(Buffer.from(fake.requests[0]!.body.message.raw, "base64url").toString()).toContain("To: ana@example.com\r\nSubject: Invoice\r\n");
  });
});

describe("gmail/modify-labels@1", () => {
  const input = { messageId: "m1", remove: [ "UNREAD" ] };

  test("POST /gmail/v1/users/me/messages/m1/modify: what it sends and what it answers", async () => {
    const out = await modifyLabels(input as any, ctx());
    expect(out).toEqual({ id: "m1", labelIds: [ "INBOX" ] } as any);
    fits(out, modifyLabelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/gmail/v1/users/me/messages/m1/modify");
    expect(req.body).toEqual({ addLabelIds: [], removeLabelIds: [ "UNREAD" ] });
  });
});

describe("gmail/list-labels@1", () => {
  const input = {};

  test("GET /gmail/v1/users/me/labels: what it sends and what it answers", async () => {
    const out = await listLabels(input as any, ctx());
    expect(out).toEqual({ labels: [ { id: "INBOX", name: "INBOX", type: "system" } ] } as any);
    fits(out, listLabelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/gmail/v1/users/me/labels");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getMessage, { messageId: "m1" }, getMessageContract, "/gmail/v1/users/me/messages/m1"],
  [getAttachment, { messageId: "m1", attachmentId: "att1" }, getAttachmentContract, "/gmail/v1/users/me/messages/m1/attachments/att1"],
  [reply, { messageId: "m1", text: "Thanks" }, replyContract, "/gmail/v1/users/me/messages/m1"],
  [createDraft, { to: "ana@example.com", subject: "Invoice", text: "Hi" }, createDraftContract, "/gmail/v1/users/me/drafts"],
  [modifyLabels, { messageId: "m1", remove: [ "UNREAD" ] }, modifyLabelsContract, "/gmail/v1/users/me/messages/m1/modify"],
  [listLabels, {}, listLabelsContract, "/gmail/v1/users/me/labels"],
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

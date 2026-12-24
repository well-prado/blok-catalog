// The telegram nodes against the fake Telegram: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/bot";
import sendMedia from "../nodes/v1/telegram/send-media/send-media";
import sendMediaContract from "../nodes/v1/telegram/send-media/send-media.contract.json";
import editMessage from "../nodes/v1/telegram/edit-message/edit-message";
import editMessageContract from "../nodes/v1/telegram/edit-message/edit-message.contract.json";
import deleteMessage from "../nodes/v1/telegram/delete-message/delete-message";
import deleteMessageContract from "../nodes/v1/telegram/delete-message/delete-message.contract.json";
import answerCallback from "../nodes/v1/telegram/answer-callback/answer-callback";
import answerCallbackContract from "../nodes/v1/telegram/answer-callback/answer-callback.contract.json";
import getFile from "../nodes/v1/telegram/get-file/get-file";
import getFileContract from "../nodes/v1/telegram/get-file/get-file.contract.json";
import setWebhook from "../nodes/v1/telegram/set-webhook/set-webhook";
import setWebhookContract from "../nodes/v1/telegram/set-webhook/set-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-telegram-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { telegram: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("telegram/send-media@1", () => {
  const input = { chatId: "42", type: "photo", media: "https://example.com/a.png", caption: "Hi", buttons: [ [ { text: "Open", url: "https://example.com" } ] ] };

  test("POST /botfake-telegram-token/sendPhoto: what it sends and what it answers", async () => {
    const out = await sendMedia(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: 7 } as any);
    fits(out, sendMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/sendPhoto");
    expect(req.body).toEqual({ chat_id: "42", caption: "Hi", photo: "https://example.com/a.png", reply_markup: { inline_keyboard: [ [ { text: "Open", url: "https://example.com" } ] ] } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMedia(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMediaContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("bytes go as a multipart upload", async () => {
    await sendMedia({ chatId: "42", type: "document", contentBase64: "aGk=", filename: "a.txt" }, ctx());
    expect(fake.requests[0]!.path).toBe("/botfake-telegram-token/sendDocument");
    expect(fake.requests[0]!.headers.get("content-type")).toStartWith("multipart/form-data");
    expect(String(fake.requests[0]!.body)).toContain('filename="a.txt"');
  });

  test("a chat that is not there comes as 400: not_found", async () => {
    fake.script({ path: "/botfake-telegram-token/sendPhoto", status: 400, body: refusal(400, "Bad Request: chat not found") });
    expect((await failure(sendMedia(input as any, ctx()), sendMediaContract, conn)).code).toBe("not_found");
  });
});

describe("telegram/edit-message@1", () => {
  const input = { chatId: "42", messageId: 7, text: "Done" };

  test("POST /botfake-telegram-token/editMessageText: what it sends and what it answers", async () => {
    const out = await editMessage(input as any, ctx());
    expect(out).toEqual({ messageId: 7, changed: true } as any);
    fits(out, editMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/editMessageText");
    expect(req.body).toEqual({ chat_id: "42", message_id: 7, text: "Done" });
  });

  test("the same text again: not changed, no error", async () => {
    fake.script({ path: "/botfake-telegram-token/editMessageText", status: 400, body: refusal(400, "Bad Request: message is not modified: ...") });
    expect(await editMessage(input, ctx())).toEqual({ messageId: 7, changed: false });
  });
});

describe("telegram/delete-message@1", () => {
  const input = { chatId: "42", messageId: 7 };

  test("POST /botfake-telegram-token/deleteMessage: what it sends and what it answers", async () => {
    const out = await deleteMessage(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/deleteMessage");
    expect(req.body).toEqual({ chat_id: "42", message_id: 7 });
  });

  test("already gone: deleted false, no error", async () => {
    fake.script({ path: "/botfake-telegram-token/deleteMessage", status: 400, body: refusal(400, "Bad Request: message to delete not found") });
    expect(await deleteMessage(input, ctx())).toEqual({ deleted: false });
  });
});

describe("telegram/answer-callback@1", () => {
  const input = { callbackQueryId: "q1", text: "Saved" };

  test("POST /botfake-telegram-token/answerCallbackQuery: what it sends and what it answers", async () => {
    const out = await answerCallback(input as any, ctx());
    expect(out).toEqual({ answered: true } as any);
    fits(out, answerCallbackContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/answerCallbackQuery");
    expect(req.body).toEqual({ callback_query_id: "q1", text: "Saved" });
  });
});

describe("telegram/get-file@1", () => {
  const input = { fileId: "f1" };

  test("POST /botfake-telegram-token/getFile: what it sends and what it answers", async () => {
    const out = await getFile(input as any, ctx());
    expect(out).toEqual({ filename: "a.txt", size: 2, contentBase64: "aGk=" } as any);
    fits(out, getFileContract.output);
    const req = fake.requests[0]!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/getFile");
    expect(req.body).toEqual({ file_id: "f1" });
  });
});

describe("telegram/set-webhook@1", () => {
  const input = { url: "https://app.example.com/telegram", secretToken: "s3cret" };

  test("POST /botfake-telegram-token/setWebhook: what it sends and what it answers", async () => {
    const out = await setWebhook(input as any, ctx());
    expect(out).toEqual({ set: true } as any);
    fits(out, setWebhookContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/setWebhook");
    expect(req.body).toEqual({ url: "https://app.example.com/telegram", secret_token: "s3cret" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMedia, { chatId: "42", type: "photo", media: "https://example.com/a.png", caption: "Hi", buttons: [ [ { text: "Open", url: "https://example.com" } ] ] }, sendMediaContract, "/botfake-telegram-token/sendPhoto"],
  [editMessage, { chatId: "42", messageId: 7, text: "Done" }, editMessageContract, "/botfake-telegram-token/editMessageText"],
  [deleteMessage, { chatId: "42", messageId: 7 }, deleteMessageContract, "/botfake-telegram-token/deleteMessage"],
  [answerCallback, { callbackQueryId: "q1", text: "Saved" }, answerCallbackContract, "/botfake-telegram-token/answerCallbackQuery"],
  [getFile, { fileId: "f1" }, getFileContract, "/botfake-telegram-token/getFile"],
  [setWebhook, { url: "https://app.example.com/telegram", secretToken: "s3cret" }, setWebhookContract, "/botfake-telegram-token/setWebhook"],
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
    const e: any = await run(input, ctx({ connections: { telegram: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

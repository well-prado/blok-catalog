// The evolution-api nodes against the fake Evolution API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendText from "../nodes/v1/evolution-api/send-text/send-text";
import sendTextContract from "../nodes/v1/evolution-api/send-text/send-text.contract.json";
import sendMedia from "../nodes/v1/evolution-api/send-media/send-media";
import sendMediaContract from "../nodes/v1/evolution-api/send-media/send-media.contract.json";
import checkNumbers from "../nodes/v1/evolution-api/check-numbers/check-numbers";
import checkNumbersContract from "../nodes/v1/evolution-api/check-numbers/check-numbers.contract.json";
import createInstance from "../nodes/v1/evolution-api/create-instance/create-instance";
import createInstanceContract from "../nodes/v1/evolution-api/create-instance/create-instance.contract.json";
import getInstance from "../nodes/v1/evolution-api/get-instance/get-instance";
import getInstanceContract from "../nodes/v1/evolution-api/get-instance/get-instance.contract.json";
import getQrCode from "../nodes/v1/evolution-api/get-qr-code/get-qr-code";
import getQrCodeContract from "../nodes/v1/evolution-api/get-qr-code/get-qr-code.contract.json";
import setWebhook from "../nodes/v1/evolution-api/set-webhook/set-webhook";
import setWebhookContract from "../nodes/v1/evolution-api/set-webhook/set-webhook.contract.json";
import listMessages from "../nodes/v1/evolution-api/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/evolution-api/list-messages/list-messages.contract.json";
import listGroups from "../nodes/v1/evolution-api/list-groups/list-groups";
import listGroupsContract from "../nodes/v1/evolution-api/list-groups/list-groups.contract.json";
import downloadMedia from "../nodes/v1/evolution-api/download-media/download-media";
import downloadMediaContract from "../nodes/v1/evolution-api/download-media/download-media.contract.json";
import verifyWebhook from "../nodes/v1/evolution-api/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/evolution-api/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-evolution-api-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "evolution-api": { ...conn, serverUrl: fake.url } },
  ...over,
});

describe("evolution-api/send-text@1", () => {
  const input = { instance: "loja", number: "5511999999999", text: "Oi", replyTo: "M0", typingMs: 500 };

  test("POST /message/sendText/loja: what it sends and what it answers", async () => {
    const out = await sendText(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "M1", chatId: "5511999999999@s.whatsapp.net" } as any);
    fits(out, sendTextContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/message/sendText/loja");
    expect(req.body).toEqual({ number: "5511999999999", text: "Oi", delay: 500, quoted: { key: { id: "M0" } } });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendText(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendTextContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("an instance without its phone: conflict, and what to do", async () => {
    fake.script({ path: "/message/sendText/loja", status: 500, body: { status: 500, error: "Internal Server Error", response: { message: "Cannot read properties of undefined (reading 'onWhatsApp')" } } });
    const e = await failure(sendText(input as any, ctx()), sendTextContract, conn);
    expect(e.code).toBe("conflict");
    expect(e.message).toContain("get-qr-code");
  });

  test("a name that is taken, a file that is no image, an empty refusal", async () => {
    fake.script({ path: "/instance/create", status: 403, body: { status: 403, error: "Forbidden", response: { message: ['This name "loja" is already in use.'] } } });
    expect((await failure(createInstance({ instance: "loja" }, ctx()), createInstanceContract, conn)).code).toBe("conflict");
    fake.script({ path: "/message/sendText/loja", status: 500, body: { status: 500, error: "Internal Server Error", response: { message: ["Error: Input buffer contains unsupported image format"] } } });
    expect((await failure(sendText(input as any, ctx()), sendTextContract, conn)).code).toBe("invalid_input");
    fake.script({ path: "/chat/whatsappNumbers/loja", status: 400, body: {} });
    expect((await failure(checkNumbers({ instance: "loja", numbers: ["5511999999999"] }, ctx()), checkNumbersContract, conn)).code).toBe("conflict");
  });

  test("a server that is not activated: forbidden, not tried again", async () => {
    fake.script({ path: "/message/sendText/loja", status: 503, body: { error: "service not activated", code: "LICENSE_REQUIRED", message: "This Evolution API instance is not activated." } });
    expect((await failure(sendText(input as any, ctx()), sendTextContract, conn)).code).toBe("forbidden");
  });
});

describe("evolution-api/send-media@1", () => {
  const input = { instance: "loja", number: "5511999999999", kind: "document", contentBase64: "data:application/pdf;base64,aGk=", contentType: "application/pdf", fileName: "nota.pdf", caption: "Sua nota" };

  test("POST /message/sendMedia/loja: what it sends and what it answers", async () => {
    const out = await sendMedia(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: "M2", chatId: "5511999999999@s.whatsapp.net" } as any);
    fits(out, sendMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/message/sendMedia/loja");
    expect(req.body).toEqual({ number: "5511999999999", mediatype: "document", mimetype: "application/pdf", media: "aGk=", fileName: "nota.pdf", caption: "Sua nota" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMedia(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMediaContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("audio goes as a voice message", async () => {
    await sendMedia({ instance: "loja", number: "5511999999999", kind: "audio", url: "https://example.com/a.ogg", contentType: "audio/ogg" }, ctx());
    expect(fake.requests.at(-1)).toMatchObject({ path: "/message/sendWhatsAppAudio/loja", body: { number: "5511999999999", audio: "https://example.com/a.ogg" } });
  });
});

describe("evolution-api/check-numbers@1", () => {
  const input = { instance: "loja", numbers: [ "5511999999999" ] };

  test("POST /chat/whatsappNumbers/loja: what it sends and what it answers", async () => {
    const out = await checkNumbers(input as any, ctx());
    expect(out).toEqual({ numbers: [ { number: "5511999999999", exists: true, chatId: "5511999999999@s.whatsapp.net" } ] } as any);
    fits(out, checkNumbersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/chat/whatsappNumbers/loja");
    expect(req.body).toEqual({ numbers: [ "5511999999999" ] });
  });
});

describe("evolution-api/create-instance@1", () => {
  const input = { instance: "loja", ignoreGroups: true };

  test("POST /instance/create: what it sends and what it answers", async () => {
    const out = await createInstance(input as any, ctx());
    expect(out).toEqual({ instance: "loja", instanceId: "i1" } as any);
    fits(out, createInstanceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/instance/create");
    expect(req.body).toEqual({ instanceName: "loja", integration: "WHATSAPP-BAILEYS", qrcode: false, groupsIgnore: true });
  });
});

describe("evolution-api/get-instance@1", () => {
  const input = { instance: "loja" };

  test("GET /instance/connectionState/loja: what it sends and what it answers", async () => {
    const out = await getInstance(input as any, ctx());
    expect(out).toEqual({ instance: "loja", connected: true, state: "open" } as any);
    fits(out, getInstanceContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/instance/connectionState/loja");
  });
});

describe("evolution-api/get-qr-code@1", () => {
  const input = { instance: "loja" };

  test("GET /instance/connect/loja: what it sends and what it answers", async () => {
    const out = await getQrCode(input as any, ctx());
    expect(out).toEqual({ connected: false, qrDataUrl: "data:image/png;base64,aGk=", qrText: "2@abc", pairingCode: null } as any);
    fits(out, getQrCodeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/instance/connect/loja");
  });
});

describe("evolution-api/set-webhook@1", () => {
  const input = { instance: "loja", url: "https://app.example.com/whatsapp" };

  test("POST /webhook/set/loja: what it sends and what it answers", async () => {
    const out = await setWebhook(input as any, ctx({ connections: { "evolution-api": { ...conn, ...{ webhookSecret: "fake-hook-secret" }, serverUrl: fake.url } } }));
    expect(out).toEqual({ status: "set" } as any);
    fits(out, setWebhookContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/webhook/set/loja");
    expect(req.body).toEqual({ webhook: { enabled: true, url: "https://app.example.com/whatsapp", headers: { "x-webhook-secret": "fake-hook-secret" }, byEvents: false, base64: false, events: [ "MESSAGES_UPSERT" ] } });
  });

  test("no webhookSecret: a configuration error, nothing sent", async () => {
    const e: any = await setWebhook(input as any, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("evolution-api/list-messages@1", () => {
  const input = { instance: "loja", chatId: "5511999999999@s.whatsapp.net", limit: 5 };

  test("POST /chat/findMessages/loja: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { messageId: "M1", fromMe: false, author: null, name: "Ana", type: "conversation", text: "Oi", at: "2026-02-02T02:40:00.000Z" } ], total: 1, pages: 1 } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/chat/findMessages/loja");
    expect(req.body).toEqual({ where: { key: { remoteJid: "5511999999999@s.whatsapp.net" } }, page: 1, offset: 5 });
  });
});

describe("evolution-api/list-groups@1", () => {
  const input = { instance: "loja" };

  test("GET /group/fetchAllGroups/loja: what it sends and what it answers", async () => {
    const out = await listGroups(input as any, ctx());
    expect(out).toEqual({ groups: [ { chatId: "1203@g.us", name: "Clientes", members: 12 } ] } as any);
    fits(out, listGroupsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/group/fetchAllGroups/loja");
    expect(Object.fromEntries(req.query)).toEqual({ getParticipants: "false" });
  });
});

describe("evolution-api/download-media@1", () => {
  const input = { instance: "loja", messageId: "M1" };

  test("POST /chat/getBase64FromMediaMessage/loja: what it sends and what it answers", async () => {
    const out = await downloadMedia(input as any, ctx());
    expect(out).toEqual({ fileName: "a.jpg", contentType: "image/jpeg", contentBase64: "aGk=" } as any);
    fits(out, downloadMediaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/chat/getBase64FromMediaMessage/loja");
    expect(req.body).toEqual({ message: { key: { id: "M1" } }, convertToMp4: false });
  });
});

describe("evolution-api/verify-webhook@1", () => {
  const input = {"secret":"fake-hook-secret","body":"{\"event\":\"messages.upsert\",\"instance\":\"loja\",\"data\":{\"key\":{\"remoteJid\":\"5511999999999@s.whatsapp.net\",\"fromMe\":false,\"id\":\"M1\"},\"pushName\":\"Ana\",\"message\":{\"conversation\":\"Oi\"},\"messageType\":\"conversation\",\"messageTimestamp\":1770000000},\"date_time\":\"2026-01-01T00:00:00Z\",\"server_url\":\"https://evo.example.com\",\"apikey\":\"never-shown\"}"};
  const hookCtx = () => ctx({ connections: { "evolution-api": { webhookSecret: "fake-hook-secret" } } });

  test("the secret of the connection: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"messages.upsert","instance":"loja","chatId":"5511999999999@s.whatsapp.net","messageId":"M1","fromMe":false,"name":"Ana","text":"Oi","data":{"key":{"remoteJid":"5511999999999@s.whatsapp.net","fromMe":false,"id":"M1"},"pushName":"Ana","message":{"conversation":"Oi"},"messageType":"conversation","messageTimestamp":1770000000}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another secret: invalid_signature", async () => {
    expect((await failure(verifyWebhook({ ...input, secret: "guess" }, hookCtx()), verifyWebhookContract, {})).code).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx({ connections: {} })).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendText, { instance: "loja", number: "5511999999999", text: "Oi", replyTo: "M0", typingMs: 500 }, sendTextContract, "/message/sendText/loja"],
  [sendMedia, { instance: "loja", number: "5511999999999", kind: "document", contentBase64: "data:application/pdf;base64,aGk=", contentType: "application/pdf", fileName: "nota.pdf", caption: "Sua nota" }, sendMediaContract, "/message/sendMedia/loja"],
  [checkNumbers, { instance: "loja", numbers: [ "5511999999999" ] }, checkNumbersContract, "/chat/whatsappNumbers/loja"],
  [createInstance, { instance: "loja", ignoreGroups: true }, createInstanceContract, "/instance/create"],
  [getInstance, { instance: "loja" }, getInstanceContract, "/instance/connectionState/loja"],
  [getQrCode, { instance: "loja" }, getQrCodeContract, "/instance/connect/loja"],
  [listMessages, { instance: "loja", chatId: "5511999999999@s.whatsapp.net", limit: 5 }, listMessagesContract, "/chat/findMessages/loja"],
  [listGroups, { instance: "loja" }, listGroupsContract, "/group/fetchAllGroups/loja"],
  [downloadMedia, { instance: "loja", messageId: "M1" }, downloadMediaContract, "/chat/getBase64FromMediaMessage/loja"],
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
    const e: any = await run(input, ctx({ connections: { "evolution-api": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

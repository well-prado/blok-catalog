// The recipe ejected into a real app with its connectors, run under blokctl dev --workers against a fake WhatsApp and the
// fake OpenAI, whose model echoes the last message.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, FAKE_TRANSCRIPT, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { FAKE_APP_SECRET, signWebhook } from "../../../connectors/communication/whatsapp-cloud/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const CHAT = "/v1/chat/completions";

describe.skipIf(!hasBlokctl)("whatsapp-assistant", () => {
  const openai = startFakeOpenAI();
  const service = startFakeHttp((req) => {
    if (req.path === "/v27.0/m1") return Response.json({ url: `${service.url}/v27.0/file`, mime_type: "audio/ogg; codecs=opus", file_size: 3, id: "m1" });
    if (req.path === "/v27.0/file") return new Response("ogg");
    if (req.body?.status === "read") return Response.json({ success: true });
    return Response.json({ messaging_product: "whatsapp", contacts: [{ input: req.body.to, wa_id: req.body.to }], messages: [{ id: "wamid.OUT" }] });
  });
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("whatsapp-assistant", {
      connections: {
        whatsapp: { provider: "whatsapp-cloud", fields: { accessToken: "fake", phoneNumberId: "100", appSecret: FAKE_APP_SECRET, verifyToken: "minhas palavras", apiBase: `${service.url}/v27.0` } },
        openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } },
      },
      env: { BLOK_PUBLIC_ASSISTANT_MODEL: "fake-model" },
      workers: true,
    });
  }, 120_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
    service.stop();
  });
  beforeEach(() => (openai.reset(), service.reset()));

  let ids = 0;
  const hook = (value: object) => ({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "100" }, ...value } }] }] });
  const message = (from: string, type: string, inside: object) => ({ from, id: `wamid.IN${++ids}`, timestamp: "1767225600", type, [type]: inside });
  const text = (from: string, body: string) => hook({ messages: [message(from, "text", { body })] });
  const voice = (from: string) => hook({ messages: [message(from, "audio", { id: "m1", mime_type: "audio/ogg; codecs=opus", voice: true })] });
  const post = async (event: object, secret = FAKE_APP_SECRET) => {
    const body = JSON.stringify(event);
    return (await fetch(`${app.url}/webhooks/whatsapp`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": await signWebhook(body, secret) }, body })).status;
  };
  const sent = () => service.requests.filter((r) => r.body?.type === "text").map((r) => [r.body.to, r.body.text.body]);
  const asked = () => openai.requestsTo(CHAT, "POST").map((r: any) => r.body.messages);

  test("answers with the conversation in mind, each person their own, and a message that comes twice once", async () => {
    const first = text("10", "Vocês abrem sábado?");
    expect(await post(first)).toBe(200);
    await eventually(() => sent().length === 1);
    expect(await post(first)).toBe(200);
    await post(text("10", "E domingo?"));
    await eventually(() => sent().length === 2);
    await post(text("20", "Oi"));
    await eventually(() => sent().length === 3);
    expect(sent()).toEqual([["10", "echo: Vocês abrem sábado?"], ["10", "echo: E domingo?"], ["20", "echo: Oi"]]);
    expect(asked().map((m) => m.length)).toEqual([2, 4, 2]); // the system's text first
    expect(asked()[0][0].content).toContain("You are the assistant of this business");
    expect(asked()[1].slice(1).map((m: any) => m.content)).toEqual(["Vocês abrem sábado?", "echo: Vocês abrem sábado?", "E domingo?"]);
  }, 60_000);

  test("a voice message is transcribed and answered", async () => {
    await post(voice("30"));
    await eventually(() => sent().length === 1);
    expect(sent()).toEqual([["30", `echo: ${FAKE_TRANSCRIPT}`]]);
  }, 30_000);

  test("several messages in one webhook are each answered; a sticker and a delivery status are not", async () => {
    await post(hook({ messages: [message("41", "sticker", { id: "s1", mime_type: "image/webp" }), message("42", "text", { body: "um" }), message("43", "text", { body: "dois" })] }));
    await post(hook({ statuses: [{ id: "wamid.OUT", status: "delivered", timestamp: "1767225600", recipient_id: "42" }] }));
    await eventually(() => sent().length === 2);
    await Bun.sleep(500);
    expect(sent().sort()).toEqual([["42", "echo: um"], ["43", "echo: dois"]]);
    expect(service.requests.filter((r) => r.body?.status === "read")).toHaveLength(3);
  }, 30_000);

  test("Meta's check of the address, and a signature that does not match", async () => {
    const confirm = (token: string) => fetch(`${app.url}/webhooks/whatsapp?hub.mode=subscribe&hub.challenge=123&hub.verify_token=${encodeURIComponent(token)}`);
    const ok = await confirm("minhas palavras");
    expect([ok.status, await ok.text()]).toEqual([200, "123"]);
    expect((await confirm("other")).status).toBe(403);
    expect(await post(text("44", "x"), "another-secret")).toBe(401);
    expect(service.requests).toHaveLength(0);
  }, 30_000);

  test("while OpenAI says there are too many calls the answer waits, and goes out once", async () => {
    openai.script({ path: CHAT, status: 429, headers: { "retry-after": "1" }, body: { error: { message: "slow down", type: "requests" } } });
    await post(text("50", "Oi"));
    await eventually(() => sent().length === 1, 40_000);
    expect(sent()).toEqual([["50", "echo: Oi"]]);
  }, 60_000);

  test("two messages at once are answered one after the other; when the model refuses, the person is told", async () => {
    openai.script({ path: CHAT, status: 429, headers: { "retry-after": "1" }, body: { error: { message: "slow down", type: "requests" } } });
    await post(text("70", "um"));
    await post(text("70", "dois"));
    await post(text("71", "três")); // does not wait for them
    await eventually(() => sent().length === 3, 40_000);
    expect(sent()).toEqual([["71", "echo: três"], ["70", "echo: um"], ["70", "echo: dois"]]);
    service.reset();
    openai.script({ path: CHAT, status: 401, body: { error: { message: "bad key" } } });
    await post(text("72", "Oi"));
    await eventually(() => sent().length === 1, 20_000);
    expect(sent()[0]).toEqual(["72", expect.stringContaining("Sorry, I could not answer")]);
    await post(text("72", "E agora?"));
    await eventually(() => sent().length === 2, 20_000);
    expect(sent()[1]).toEqual(["72", "echo: E agora?"]);
  }, 90_000);

  test("someone who writes without end is answered 30 times", async () => {
    for (let i = 0; i < 33; i++) expect(await post(text("60", `n${i}`))).toBe(200);
    await eventually(() => sent().length === 30, 60_000);
    await Bun.sleep(1_000);
    expect(sent()).toHaveLength(30);
  }, 90_000);
});

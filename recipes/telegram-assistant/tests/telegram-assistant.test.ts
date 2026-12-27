// The recipe ejected into a real app with its connectors, run under blokctl dev --workers against a fake Telegram and the
// fake OpenAI, whose model echoes the last message.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, FAKE_TRANSCRIPT, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const SECRET = "fake-webhook-secret";
const CHAT = "/v1/chat/completions";

describe.skipIf(!hasBlokctl)("telegram-assistant", () => {
  const openai = startFakeOpenAI();
  const service = startFakeHttp((req) => {
    if (req.path.endsWith("/getFile")) return Response.json({ ok: true, result: { file_id: "v1", file_size: 3, file_path: "voice/file_1.oga" } });
    if (req.path.endsWith("/voice/file_1.oga")) return new Response("ogg");
    return Response.json({ ok: true, result: { message_id: 1, date: 1_700_000_000, chat: { id: 1, type: "private" } } });
  });
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("telegram-assistant", {
      connections: {
        telegram: { provider: "telegram", fields: { token: "1:fake", webhookSecret: SECRET, apiBase: service.url } },
        openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } },
      },
      env: { BLOK_PUBLIC_ASSISTANT_MODEL: "fake-model", BLOK_PUBLIC_ASSISTANT_HELLO: "Oi! Pergunte o que quiser." },
      workers: true,
    });
  }, 120_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
    service.stop();
  });
  beforeEach(() => (openai.reset(), service.reset()));

  let updates = 0;
  const update = (chat: string, message: object) => ({ update_id: ++updates, message: { message_id: updates, date: 1_700_000_000, chat: { id: Number(chat), type: "private" }, ...message } });
  const text = (chat: string, said: string) => update(chat, { text: said });
  const voice = (chat: string) => update(chat, { voice: { file_id: "v1", duration: 2, mime_type: "audio/ogg" } });
  const post = async (body: object, secret = SECRET) =>
    (await fetch(`${app.url}/webhooks/telegram`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(body) })).status;
  const sent = () => service.requests.filter((r) => r.path.endsWith("/sendMessage")).map((r) => [r.body.chat_id, r.body.text]);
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

  test("/reset forgets the conversation; a photo is left alone; a wrong secret is refused", async () => {
    await post(text("40", "Meu nome é Ana"));
    await eventually(() => sent().length === 1);
    await post(text("40", "/reset"));
    await eventually(() => sent().length === 2);
    expect(sent()[1]).toEqual(["40", "Oi! Pergunte o que quiser."]);
    await post(update("40", { photo: [{ file_id: "p1" }] }));
    await post(text("40", "Qual é o meu nome?"));
    await eventually(() => sent().length === 3);
    expect(asked().at(-1)).toHaveLength(2);
    expect(await post(text("40", "x"), "wrong")).toBe(401);
    expect(asked()).toHaveLength(2);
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

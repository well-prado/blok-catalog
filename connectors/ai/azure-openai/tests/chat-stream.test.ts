// azure-openai/chat@1 when a caller listens (ctx.write): the text goes out in pieces, and the output is the one of a plain call.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { eventsOf, streamOf } from "../../../../kit/fake-chat-stream";
import { startFakeHttp } from "../../../../kit/fake-http";
import { FAKE_KEY, startFakeAzure } from "../fake/server";
import contract from "../nodes/v1/azure-openai/chat/chat.contract.json";
import execute from "../nodes/v1/azure-openai/chat/chat";

const fake = startFakeAzure();
let raw: () => Response = () => new Response(null, { status: 500 });
const own = startFakeHttp(() => raw()); // answers the stream a test writes by hand
afterAll(() => {
  fake.stop();
  own.stop();
});
beforeEach(() => fake.reset());

const conn = (url: string) => ({ "azure-openai": { endpoint: url, apiKey: FAKE_KEY } });
const say = (text: string, over: Record<string, unknown> = {}): any => ({ model: "a-model", messages: [{ role: "user", content: text }], ...over });

// Runs the node with a listener; the pieces it wrote come beside its output or its error.
async function listen(input: any, url = fake.url, write?: (p: { text: string }) => Promise<void>) {
  const written: string[] = [];
  const keep = async (p: { text: string }) => {
    expect(Object.keys(p)).toEqual(["text"]);
    written.push(p.text);
  };
  const run = execute(input, { connections: conn(url), write: write ?? keep });
  const [out, error]: [any, any] = await run.then((o) => [o, null], (e) => [null, e]);
  if (error) expect(String(error.message)).not.toContain(FAKE_KEY);
  return { out, error, written };
}

const schema = { type: "object", properties: { city: { type: "string" } }, required: ["city"], additionalProperties: false };
const tool = { name: "find", inputSchema: schema };
const cases: [string, any][] = [
  ["a text with accents", say("olá, amanhã às três ☕ no café")],
  ["a structured answer", say("where?", { schema })],
  ["a tool call", say("find it", { tools: [tool] })],
  ["a reply cut by maxTokens", say("one two three four", { maxTokens: 2 })],
];
for (const [name, input] of cases)
  test(`${name}: the same output as a plain call, and the pieces make its text`, async () => {
    const plain: any = await execute(input, { connections: conn(fake.url) });
    expect(fake.requests[0]!.body).not.toHaveProperty("stream");
    const { out, written } = await listen(input);
    if (plain.toolCalls) plain.toolCalls[0].id = plain.message.toolCalls[0].id = out.toolCalls[0].id; // the fake counts them
    expect(out).toEqual(plain);
    expect(written.join("")).toBe(plain.text);
    if (name === "a text with accents") expect(written.length).toBeGreaterThan(3);
    expect(fake.requests[1]!.body).toMatchObject({ stream: true, stream_options: { include_usage: true } });
  });

test("the contract declares what it writes", () => {
  expect(contract.writes).toMatchObject({ type: "object", required: ["text"], additionalProperties: false });
});

test("an error before the first piece is the one of a plain call", async () => {
  fake.script({ path: "/openai/deployments/a-model/chat/completions", status: 429, headers: { "retry-after": "7" }, body: { error: { message: "slow down", code: "429" } } });
  const { error, written } = await listen(say("hi"));
  expect(error).toMatchObject({ code: "rate_limited", retryAfterMs: 7000 });
  expect(written).toEqual([]);
});

const whole = { id: "x", created: 1, model: "a-model", choices: [{ message: { content: "one two three" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 3 } };
const upTo = (mark: string) => eventsOf(whole, true).split(mark)[0]!;

test("a stream that ends early is a lost answer, not a short one", async () => {
  const cut = upTo('data: {"id":"x","object":"chat.completion.chunk","created":1,"model":"a-model","choices":[{"index":0,"delta":{},');
  raw = () => streamOf(cut);
  const { error, written } = await listen(say("hi"), own.url);
  expect(error.code).toBe("upstream_unavailable");
  expect(error.message).toContain("ended early");
  expect(written).toEqual(["one", " two", " three"]);
});

test("a connection that breaks midway: upstream_unavailable", async () => {
  const sent = new TextEncoder().encode(upTo(" two"));
  let first = true;
  raw = () => {
    first = true;
    return new Response(new ReadableStream({ pull: (c) => (first ? ((first = false), c.enqueue(sent)) : c.error()) }), { headers: { "content-type": "text/event-stream" } });
  };
  expect((await listen(say("hi"), own.url)).error.code).toBe("upstream_unavailable");
});

test("an error the service reports midway is an error, in its words and without the key", async () => {
  raw = () => streamOf(`data: {"choices":[{"delta":{"content":"one"}}]}\r\n\r\ndata: {"error":{"code":"server_error","message":"gave up on ${FAKE_KEY}"},"choices":[{"delta":{},"finish_reason":"error"}]}\r\n\r\n`);
  const { error, written } = await listen(say("hi"), own.url);
  expect(error.code).toBe("upstream_unavailable");
  expect(error.message).toContain("gave up on ***");
  expect(written).toEqual(["one"]);
});

test("a provider that answers whole although asked for pieces: one piece", async () => {
  raw = () => Response.json(whole);
  const { out, written } = await listen(say("hi"), own.url);
  expect(out.text).toBe("one two three");
  expect(written).toEqual(["one two three"]);
});

test("the caller leaves: its own error comes through, and the model is told to stop", async () => {
  let stopped = false;
  const endless = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"on "}}]}\n\n');
  raw = () =>
    new Response(
      new ReadableStream({
        async pull(c) {
          await Bun.sleep(5);
          c.enqueue(endless);
        },
        cancel() {
          stopped = true;
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  let left = 3;
  const gone = Object.assign(new Error("the caller left"), { code: "client_closed" });
  const { error } = await listen(say("hi"), own.url, async () => {
    if (!--left) throw gone;
  });
  expect(error).toBe(gone);
  for (let i = 0; i < 200 && !stopped; i++) await Bun.sleep(10);
  expect(stopped).toBe(true);
});

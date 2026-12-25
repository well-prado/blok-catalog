// The tests of a chat node that writes its reply in pieces when a caller listens (ctx.write), the same for every
// connector: the output is the one of a plain call, and an answer that did not come whole is never taken for one.
import { afterAll, expect, test } from "bun:test";
import { bytesOf, streamOf, type Protocol } from "./fake-chat-stream";
import { startFakeHttp, type FakeHttp } from "./fake-http";

export type Subject = {
  protocol: Protocol;
  execute: (input: any, ctx: any) => Promise<any>;
  contract: any;
  fake: FakeHttp;
  connections: (url: string) => object;
  secret?: string; // never in a message
  input: (text: string, over?: object) => any;
  over?: Record<string, object>; // more cases than a text, a structured answer and a tool call
  plain: (text: string) => object; // a whole answer of the API
  path: string; // where the fake takes the call that streams
};

const schema = { type: "object", properties: { n: { type: "integer" } }, required: ["n"], additionalProperties: false };
const tool = { name: "find", inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] } };

export function chatStreamTests({ protocol, execute, contract, fake, connections, secret, input, over = {}, plain, path }: Subject) {
  let raw: () => Response = () => new Response(null, { status: 500 });
  const own = startFakeHttp(() => raw()); // answers the stream a test writes by hand
  afterAll(() => own.stop());

  // Runs the node with a listener; the pieces it wrote come beside its output or its error.
  async function listen(ask: any, url = fake.url, write?: (p: { text: string }) => Promise<void>) {
    const written: string[] = [];
    const keep = async (p: { text: string }) => {
      expect(Object.keys(p)).toEqual(["text"]);
      written.push(p.text);
    };
    const [out, error]: [any, any] = await execute(ask, { connections: connections(url), write: write ?? keep }).then((o) => [o, null], (e) => [null, e]);
    if (error && secret) expect(String(error.message)).not.toContain(secret);
    return { out, error, written };
  }

  const cases = { "a text with accents": {}, "a structured answer": { schema }, "a tool call": { tools: [tool] }, ...over };
  for (const [name, more] of Object.entries(cases))
    test(`in pieces, ${name}: the output of a plain call, and the pieces make its text`, async () => {
      fake.reset();
      const ask = input("olá, amanhã às três ☕ no café", more);
      const whole = await execute(ask, { connections: connections(fake.url) });
      expect(protocol.asked(fake.requests[0]!)).toBe(false);
      const { out, error, written } = await listen(ask);
      expect(error).toBeNull();
      expect(protocol.asked(fake.requests[1]!)).toBe(true);
      // A fake that counts its calls gives each one an id of its own.
      const sameIds = (o: any) => JSON.parse(JSON.stringify(o).replace(/_fake\d+/g, "_fake"));
      expect(sameIds(out)).toEqual(sameIds(whole));
      expect(written.join("")).toBe(whole.text);
      if (!Object.keys(more).length) expect(written.length).toBeGreaterThan(3);
      if ("tools" in more) expect(out.toolCalls).toHaveLength(1);
    });

  test("the contract declares what it writes", () => {
    expect(contract.writes).toMatchObject({ type: "object", required: ["text"], additionalProperties: false });
  });

  test("in pieces, a refusal before the first one is the refusal of a plain call", async () => {
    fake.reset();
    fake.script({ path, status: 503, body: { error: { message: "busy" }, message: "busy" } });
    const { error, written } = await listen(input("hi"));
    expect(error.code).toBe("upstream_unavailable");
    expect(written).toEqual([]);
  });

  test("a stream that ends early is a lost answer, not a short one", async () => {
    raw = () => streamOf(protocol, protocol.text("one two"));
    const { error, written } = await listen(input("hi"), own.url);
    expect(error.code).toBe("upstream_unavailable");
    expect(error.message).toContain("ended early");
    expect(written).toEqual(["one two"]);
    raw = () => streamOf(protocol, protocol.events(plain("one two three")).body);
    expect((await listen(input("hi"), own.url)).error.code).toBe("upstream_unavailable");
  });

  test("a connection that breaks midway: upstream_unavailable", async () => {
    raw = () => {
      let sent = false;
      const pull = (c: ReadableStreamDefaultController) => {
        if (sent) return c.error();
        sent = true;
        c.enqueue(new Uint8Array(bytesOf(protocol.text("one"))));
      };
      return new Response(new ReadableStream({ pull }), { headers: { "content-type": protocol.type } });
    };
    expect((await listen(input("hi"), own.url)).error.code).toBe("upstream_unavailable");
  });

  test("bytes that are no event: upstream_unavailable", async () => {
    raw = () => new Response("data: <html>\n\nthis is a page, not a stream\n\n", { headers: { "content-type": "text/html" } });
    expect((await listen(input("hi"), own.url)).error.code).toBe("upstream_unavailable");
  });

  test("an error the service reports midway is an error, in its words and without the key", async () => {
    raw = () => streamOf(protocol, [...protocol.text("one"), protocol.error(`gave up on ${secret ?? "***"}`)]);
    const { error, written } = await listen(input("hi"), own.url);
    expect(error.code).toBe("upstream_unavailable");
    expect(error.message).toContain("gave up on ***");
    expect(written).toEqual(["one"]);
  });

  test("a service that answers whole although asked for pieces: one piece", async () => {
    raw = () => Response.json(plain("one two three"));
    const { out, written } = await listen(input("hi"), own.url);
    expect(out.text).toBe("one two three");
    expect(written).toEqual(["one two three"]);
  });

  test("the caller leaves: its own error comes through, and the model is told to stop", async () => {
    let stopped = false;
    const again = new Uint8Array(bytesOf(protocol.text("on ")));
    const body = () =>
      new ReadableStream({
        async pull(c) {
          await Bun.sleep(5);
          c.enqueue(again);
        },
        cancel() {
          stopped = true;
        },
      });
    raw = () => new Response(body(), { headers: { "content-type": protocol.type } });
    let left = 3;
    const gone = Object.assign(new Error("the caller left"), { code: "client_closed" });
    const { error } = await listen(input("hi"), own.url, async () => {
      if (!--left) throw gone;
    });
    expect(error).toBe(gone);
    for (let i = 0; i < 200 && !stopped; i++) await Bun.sleep(10);
    expect(stopped).toBe(true);
  });
}

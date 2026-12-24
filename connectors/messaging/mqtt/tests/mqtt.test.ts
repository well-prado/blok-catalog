// The mqtt nodes against a real Mosquitto in Docker (fake/server.ts): one test per behaviour the contracts promise.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { PASSWORD, startMosquitto } from "../fake/server";
import publishContract from "../nodes/v1/mqtt/publish/publish.contract.json";
import readContract from "../nodes/v1/mqtt/read-retained/read-retained.contract.json";
import listenContract from "../nodes/v1/mqtt/listen/listen.contract.json";
import listen from "../nodes/v1/mqtt/listen/listen";
import publish from "../nodes/v1/mqtt/publish/publish";
import readRetained from "../nodes/v1/mqtt/read-retained/read-retained";

let server: Awaited<ReturnType<typeof startMosquitto>>;
beforeAll(async () => void (server = await startMosquitto()), 60_000);
afterAll(() => server?.stop());

const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: "run_1:send", stepStarts: 1, connections: { mqtt: { ...server.conn, ...conn } }, ...over });
async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.message).not.toContain(PASSWORD);
  return e as Error & { code: string };
}
async function heard(topic: string, act: () => Promise<unknown>) {
  const client = await server.open();
  const got: [string, string, number][] = [];
  client.on("message", (_t, payload, packet) => void got.push([packet.topic, payload.toString(), packet.qos]));
  await client.subscribeAsync(topic, { qos: 2 });
  await act();
  await Bun.sleep(200);
  await client.endAsync();
  return got;
}

describe("mqtt/publish@1", () => {
  test("every QoS arrives, text as it is and the rest as JSON, in both versions", async () => {
    const got = await heard("home/a/#", async () => {
      await publish({ topic: "home/a/0", message: "on", qos: 0 }, ctx());
      await publish({ topic: "home/a/1", message: { on: true } }, ctx());
      await publish({ topic: "home/a/2", contentBase64: "b2k=", qos: 2 }, ctx({}, { version: "5" }));
    });
    expect(got).toEqual([["home/a/0", "on", 0], ["home/a/1", '{"on":true}', 1], ["home/a/2", "oi", 2]]);
  });

  test("a later start sends nothing, unless atLeastOnce is on", async () => {
    const got = await heard("home/b", async () => {
      expect(await publish({ topic: "home/b", message: "x" }, ctx({ stepStarts: 2 }))).toEqual({ status: "maybe_sent" });
      expect(await publish({ topic: "home/b", message: "again", atLeastOnce: true }, ctx({ stepStarts: 2 }))).toEqual({ status: "sent" });
    });
    expect(got.map((g) => g[1])).toEqual(["again"]);
  });

  test("refusals: a wildcard, a wrong password, a topic it may not use (MQTT 5 says so), nothing listening", async () => {
    const code = async (topic: string, conn = {}) => (await failure(publish({ topic, message: "x" }, ctx({}, conn)), publishContract)).code;
    expect(await code("home/#")).toBe("invalid_input");
    expect(await code("home/x", { password: "wrong-one" })).toBe("unauthorized");
    expect(await code("home/x", { password: "wrong-one", version: 5 })).toBe("unauthorized");
    expect(await code("office/x", { version: 5 })).toBe("forbidden");
    expect(await code("home/x", { url: "mqtt://127.0.0.1:9" })).toBe("mqtt_not_sent");
    expect(publishContract.nothingDone).toEqual(["mqtt_not_sent"]);
    const e: any = await publish({ topic: "a", message: "x" }, ctx({}, { url: "http://a:secret-pw@b" })).catch((e) => e);
    expect(e.code).toBeUndefined();
    expect(e.message).not.toContain("secret-pw");
  });
});

describe("mqtt/read-retained@1", () => {
  test("the last retained value of each topic, and nothing for one that has none", async () => {
    for (const [t, message] of [["home/r/kitchen", { c: 21 }], ["home/r/kitchen", { c: 22 }], ["home/r/hall", "off"]] as const) await publish({ topic: t, message, retain: true }, ctx());
    await publish({ topic: "home/r/gone", message: "x" }, ctx());
    const out = await readRetained({ topics: ["home/r/+"], format: "json" }, ctx());
    expect(out).toEqual({ messages: [{ topic: "home/r/hall", value: "off" }, { topic: "home/r/kitchen", value: { c: 22 } }], more: false });
    expect(await readRetained({ topics: ["home/r/+"], limit: 1 }, ctx())).toMatchObject({ messages: [{}], more: true });
    expect(await readRetained({ topics: ["home/none"], quietMs: 100 }, ctx())).toEqual({ messages: [], more: false });
  });

  test("nothing listening", async () => {
    expect((await failure(readRetained({ topics: ["home/#"] }, ctx({}, { url: "mqtt://127.0.0.1:9" })), readContract)).code).toBe("upstream_unavailable");
  });
});

describe("mqtt/listen@1", () => {
  // A host's ctx.deliver: stores messages and cursor; `lose` fails that store, as a crash before it.
  const host = (conn = {}) => {
    const state = { got: [] as any[], cursor: null as any, lose: 0 };
    let calls = 0;
    const deliver = async (messages: any[], cursor?: any) => {
      if (messages.length && ++calls === state.lose) throw Object.assign(new Error("gone"), { code: "source_lost" });
      state.got.push(...messages);
      state.cursor = cursor ?? state.cursor;
      return messages.length;
    };
    const run = (input: any, listenMs = 500) => listen(input, { ...ctx({}, conn), deliver, cursor: state.cursor, listenMs } as any);
    return { state, run, seen: () => state.got.map((m) => m.value.value) };
  };

  for (const version of ["4", "5"])
    test(`MQTT ${version}: hears messages, also those sent while it was away, each once`, async () => {
      const topic = `home/l${version}/a`;
      const input = { topics: [`home/l${version}/+`], clientId: `app-${version}`, format: "json" };
      const { state, run, seen } = host({ version });
      const first = run(input);
      await Bun.sleep(200);
      await publish({ topic, message: { n: 1 } }, ctx());
      await first;
      await publish({ topic, message: { n: 2 } }, ctx());
      await publish({ topic, message: { n: 3 } }, ctx());
      await run(input);
      await run(input);
      expect(seen()).toEqual([{ n: 1 }, { n: 2 }, { n: 3 }]);
      expect(state.got[0]).toMatchObject({ key: topic, value: { topic, qos: 1 } });
    });

  test("a message that was not stored comes again", async () => {
    const input = { topics: ["home/again/#"], clientId: "app-again" };
    const { state, run, seen } = host();
    await run(input);
    for (const message of ["a", "b", "c"]) await publish({ topic: "home/again/x", message }, ctx());
    state.lose = 2;
    expect((await run(input).catch((e: any) => e)).code).toBe("source_lost");
    await run(input);
    expect(seen()).toEqual(["a", "b", "c"]);
  });

  test("a stream of messages loses and repeats none when a call ends in the middle", async () => {
    const input = { topics: ["home/busy"], clientId: "app-busy" };
    const { run, seen } = host();
    await run(input, 50);
    const sending = (async () => {
      const client = await server.open();
      for (let i = 0; i < 300; i++) await client.publishAsync("home/busy", String(i), { qos: 1 });
      await client.endAsync();
    })();
    for (let i = 0; i < 8; i++) await run(input, 60);
    await sending;
    await run(input, 1_000);
    expect(seen()).toEqual(Array.from({ length: 300 }, (_, i) => String(i)));
  }, 20_000);

  test("retained state is left out, and a topic taken off the list stops", async () => {
    await publish({ topic: "home/r/one", message: "state", retain: true } as any, ctx());
    const { run, seen } = host();
    await run({ topics: ["home/r/#", "home/s/#"], clientId: "app-r" });
    await run({ topics: ["home/s/#"], clientId: "app-r" });
    await publish({ topic: "home/r/one", message: "no" }, ctx());
    await publish({ topic: "home/s/one", message: "yes" }, ctx());
    await run({ topics: ["home/s/#"], clientId: "app-r" });
    expect(seen()).toEqual(["yes"]);
  });

  test("a wrong password; nothing listening", async () => {
    const run = (conn: object) => failure(listen({ topics: ["a"], clientId: "app-x" }, { ...ctx({}, conn), deliver: async () => 0, listenMs: 300 } as any), listenContract);
    expect((await run({ password: "wrong" })).code).toBe("unauthorized");
    expect((await run({ url: "mqtt://127.0.0.1:9" })).code).toBe("upstream_unavailable");
  });
});

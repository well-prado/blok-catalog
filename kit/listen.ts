// The host's side of a stream's source, for the tests of `listen` nodes: it keeps what was delivered and the cursor in one
// step, as BLOK does (ADR 0061), and leaves out an id it already has. `lose` makes the next store fail with nothing kept.
import { expect, test } from "bun:test";
import type { FakeHttp } from "./fake-http";

type Stored = { id: string; value: any };
type Node = (input: any, ctx: any) => Promise<{ nextAt: number }>;

export function startHost(node: Node, input: object, connections: object = {}) {
  const host = {
    stored: [] as Stored[],
    cursor: null as any,
    warned: [] as string[],
    lose: false,
    nextAt: 0, // when the last call asked to be called again
    ids: () => host.stored.map((m) => m.id),
    // One call, which looks once: a look is always due, and the call ends after it.
    look: async (over: object = {}) => {
      const before = host.stored.length;
      const { nextAt } = await node({ ...input, everySeconds: 0, ...over }, {
        connections,
        cursor: structuredClone(host.cursor),
        listenMs: 0,
        log: { warn: (m: string) => void host.warned.push(m) },
        deliver: async (messages: Stored[], cursor?: unknown) => {
          if (host.lose && messages.length) {
            host.lose = false;
            throw new Error("the database went away");
          }
          const fresh = messages.filter((m) => !host.stored.some((s) => s.id === m.id));
          host.stored.push(...structuredClone(fresh));
          if (cursor !== undefined) host.cursor = JSON.parse(JSON.stringify(cursor));
          return fresh.length;
        },
      });
      host.nextAt = nextAt;
      return host.stored.slice(before);
    },
    // Looks until nothing more is to come: a page a look.
    drain: async () => {
      const before = host.stored.length;
      for (let quiet = 0; quiet < 2; ) quiet = (await host.look()).length ? 0 : quiet + 1;
      return host.stored.slice(before);
    },
  };
  return host;
}

// What every node that asks for news promises. `add` puts one new item into the fake and answers the id its message has;
// `path` is a call each look makes.
export function promises(name: string, start: () => { fake: FakeHttp; host: ReturnType<typeof startHost>; add: () => string }, path: string, contract: { errors: string[] }) {
  test(`${name}: starts from now, then brings each new item once`, async () => {
    const { host, add } = start();
    add();
    expect(await host.look()).toEqual([]);
    const two = [add(), add()];
    expect((await host.look()).map((m) => m.id)).toEqual(two);
    expect(await host.look()).toEqual([]);
    const third = add();
    expect((await host.look()).map((m) => m.id)).toEqual([third]);
  });

  test(`${name}: each look says when the next one is, and a call before that asks nothing`, async () => {
    const { fake, host } = start();
    const from = Date.now();
    for (const call of ["the first", "a call before its time"]) {
      await host.look({ everySeconds: 3600 });
      expect([call, Number.isInteger(host.nextAt), Math.abs(host.nextAt - from - 3_600_000) < 5_000]).toEqual([call, true, true]);
      if (call === "the first") fake.reset();
    }
    expect(fake.requests).toEqual([]);
    host.cursor.next = Date.now();
    await host.look({ everySeconds: 3600 });
    expect(fake.requests.length).toBeGreaterThan(0);
    expect(host.nextAt).toBeGreaterThan(from + 3_500_000);
  });

  test(`${name}: what could not be stored comes again`, async () => {
    const { host, add } = start();
    await host.look();
    const id = add();
    host.lose = true;
    expect(await host.look().then(() => "stored", (e) => e.message)).toBe("the database went away");
    expect(host.stored).toEqual([]);
    expect((await host.look()).map((m) => m.id)).toEqual([id]);
  });

  test(`${name}: after a 429 it asks again only when the service said`, async () => {
    const { fake, host, add } = start();
    await host.look();
    const id = add();
    fake.script({ path, status: 429, headers: { "retry-after": "120" }, body: { error: { message: "slow down" } } });
    const e: any = await host.look().then(() => null, (e) => e);
    expect(e?.code).toBe("rate_limited");
    expect(contract.errors).toContain("rate_limited");
    expect(e.retryAfterMs).toBe(120_000);
    const asked = fake.requests.length;
    expect(await host.look()).toEqual([]);
    expect(fake.requests.length).toBe(asked);
    host.cursor.next = Date.now();
    expect((await host.look()).map((m) => m.id)).toEqual([id]);
  });

  test(`${name}: a changed input starts from now again`, async () => {
    const { host, add } = start();
    await host.look();
    add();
    host.cursor.of = "another input";
    expect(await host.look()).toEqual([]);
    const id = add();
    expect((await host.look()).map((m) => m.id)).toEqual([id]);
  });
}

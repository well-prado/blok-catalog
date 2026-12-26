// What every connector's ensure-webhook and delete-webhook promise, checked against a fake that keeps the webhooks it is
// given: once or many times, one webhook is left, and no secret comes out in plain.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { createDecipheriv } from "node:crypto";
import { type Recorded, startFakeHttp } from "./fake-http";

export type Stored = { id: string; url: string; [field: string]: any };
type Contract = { errors: string[]; output: any };
type Case = {
  name: string;
  ensure: (input: any, ctx: any) => Promise<any>;
  remove: (input: any, ctx: any) => Promise<{ deleted: number }>;
  contracts: { ensure: Contract; remove: Contract };
  // The service: reads and changes `hooks`. `id()` gives the next id.
  serve: (hooks: Stored[], req: Recorded, id: () => string) => Response;
  connection: Record<string, unknown>; // without apiBase
  base?: string; // the field that holds the address, apiBase by default
  ask: Record<string, unknown>; // ensure's input but url and webhookId
  where?: Record<string, unknown>; // delete's input but url and webhookId
  signed: { by: "us"; field: string; at: (hook: Stored) => unknown } | { by: "service"; once: boolean } | { by: "none" };
};

const KEY = "11".repeat(32);
const ONE = "https://app.example.com/hooks";
const TWO = "https://new.example.com/hooks";
const opened = (sealed: string, aad = "") => {
  const [kid, text] = sealed.split(".");
  expect(kid).toBe("k1");
  const bytes = Buffer.from(text!, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", Buffer.from(KEY, "hex"), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(aad));
  cipher.setAuthTag(bytes.subarray(-16));
  return cipher.update(bytes.subarray(12, -16), undefined, "utf8") + cipher.final("utf8");
};

export function oneWebhook(c: Case) {
  describe(`${c.name}: one webhook`, () => {
    let hooks: Stored[] = [];
    let made = 0;
    let lose = false; // the next change happens, and its answer is lost
    const fake = startFakeHttp((req) => {
      const before = JSON.stringify(hooks);
      const answer = c.serve(hooks, req, () => `${100 + ++made}`);
      if (!lose || JSON.stringify(hooks) === before) return answer;
      lose = false;
      return new Response(new ReadableStream({ pull: (s) => s.error() }));
    });
    afterAll(() => fake.stop());
    beforeEach(() => {
      fake.reset();
      hooks = [];
      made = 0;
      lose = false;
    });
    let step = 0;
    const ctx = (over: Record<string, unknown> = {}) => ({
      stepKey: `run_1:${++step}`, attempt: 1, stepStarts: 1,
      connections: { [c.name]: { ...c.connection, [c.base ?? "apiBase"]: fake.url, ...over }, key: { secret: KEY } },
    });
    const ensure = async (more: Record<string, unknown> = {}, at = ctx()) => {
      const out = await c.ensure({ url: ONE, ...c.ask, ...more }, at);
      for (const field of Object.keys(out)) if (out[field] !== undefined) expect(Object.keys(c.contracts.ensure.output.properties)).toContain(field);
      const secret = hooks.find((h) => h.id === out.webhookId)?.secret;
      if (typeof secret === "string") expect(JSON.stringify(out)).not.toContain(secret);
      return out;
    };
    const remove = (input: Record<string, unknown>) => c.remove({ ...c.where, ...input }, ctx());

    test("publishing twice leaves one, with the id kept or without it", async () => {
      const first = await ensure();
      expect(first.status).toBe("created");
      expect(hooks.map((h) => h.url)).toEqual([ONE]);
      const second = await ensure({ webhookId: first.webhookId });
      expect(second).toMatchObject({ status: "updated", webhookId: first.webhookId });
      await ensure();
      expect(hooks.map((h) => h.url)).toEqual([ONE]);
    });

    test("a new domain moves it", async () => {
      const { webhookId } = await ensure();
      const moved = await ensure({ url: TWO, webhookId });
      expect(hooks.map((h) => [h.id, h.url])).toEqual([[moved.webhookId, TWO]]);
    });

    test("a preview with its own address and no id leaves production's alone", async () => {
      const production = await ensure();
      const preview = await ensure({ url: TWO });
      expect(hooks.map((h) => h.id).sort()).toEqual([production.webhookId, preview.webhookId].sort());
      expect(hooks.find((h) => h.id === production.webhookId)!.url).toBe(ONE);
    });

    test("the answer to its creation is lost: the next try leaves one", async () => {
      lose = true;
      const e: any = await ensure().catch((e) => e);
      expect(e.code).toBe("upstream_unavailable");
      expect(hooks).toHaveLength(1);
      const out = await ensure();
      expect(hooks.map((h) => [h.id, h.url])).toEqual([[out.webhookId, ONE]]);
    });

    test("two of the same address end as one", async () => {
      const { webhookId } = await ensure();
      hooks.push({ ...hooks[0]!, id: "9999" });
      await ensure({ webhookId });
      expect(hooks.map((h) => h.id)).toEqual([webhookId]);
    });

    test("one deleted by hand is made again", async () => {
      const { webhookId } = await ensure();
      hooks.length = 0;
      const again = await ensure({ webhookId });
      expect(again.status).toBe("created");
      expect(hooks.map((h) => h.id)).toEqual([again.webhookId]);
    });

    test("delete by id, by url, and what is not there", async () => {
      const { webhookId } = await ensure();
      await ensure({ url: TWO });
      expect(await remove({ webhookId })).toEqual({ deleted: 1 });
      expect(hooks.map((h) => h.url)).toEqual([TWO]);
      expect(await remove({ webhookId })).toEqual({ deleted: 0 });
      expect(await remove({ url: TWO })).toEqual({ deleted: 1 });
      expect(await remove({ url: TWO })).toEqual({ deleted: 0 });
      expect(hooks).toEqual([]);
      expect((await remove({}).catch((e) => e)).code).toBe("invalid_input");
    });

    test("an address that is not https is refused before anything is asked", async () => {
      expect((await ensure({ url: "http://app.example.com/hooks" }).catch((e) => e)).code).toBe("invalid_input");
      expect(hooks).toEqual([]);
    });

    if (c.signed.by === "us") {
      const { field, at } = c.signed;
      test("the connection's secret goes on creation and on update, and never without it", async () => {
        const { webhookId } = await ensure();
        expect(at(hooks[0]!)).toBe(c.connection[field]);
        hooks[0]!.url = TWO; // as if moved by hand
        await ensure({ webhookId });
        expect(at(hooks[0]!)).toBe(c.connection[field]);
        const sent = fake.requests.length;
        const e: any = await ensure({}, ctx({ [field]: undefined })).catch((e) => e);
        expect(e.message).toContain(field);
        expect(fake.requests).toHaveLength(sent);
      });
    }
    if (c.signed.by === "service") {
      const { once } = c.signed;
      test("the service's secret comes encrypted, for `sealed` to open", async () => {
        const first = await ensure({ aad: "production" });
        expect(opened(first.secretSealed, "production")).toBe(hooks[0]!.secret);
        const second = await ensure({ webhookId: first.webhookId });
        if (once) expect(second.secretSealed).toBeNull();
        else expect(opened(second.secretSealed)).toBe(hooks[0]!.secret);
        const third = await ensure(); // the app lost what it kept
        expect(opened(third.secretSealed)).toBe(hooks[0]!.secret);
      });
      test("without a good key nothing is made", async () => {
        const at: any = ctx();
        at.connections.key = { secret: "short" };
        expect((await ensure({}, at).catch((e) => e)).message).toContain("32 bytes");
        expect(fake.requests).toHaveLength(0);
      });
    }

    test.each([[401, "unauthorized"], [403, "forbidden"], [429, "rate_limited"], [500, "upstream_unavailable"]])("%i is %s, with no secret in it", async (status, code) => {
      fake.script({ path: fake.requests[0]?.path ?? "*", status, headers: { "retry-after": "60" }, body: {}, times: 5 }, ...["/*", "/*/*", "/*/*/*", "/*/*/*/*", "/*/*/*/*/*", "/*/*/*/*/*/*"].map((path) => ({ path, status, headers: { "retry-after": "60" }, body: {}, times: 5 })));
      const e: any = await ensure().catch((e) => e);
      expect(e.code).toBe(code);
      expect(c.contracts.ensure.errors).toContain(code);
      for (const v of Object.values(c.connection)) if (typeof v === "string" && v.startsWith("fake-")) expect(String(e.message)).not.toContain(v);
    });
  });
}

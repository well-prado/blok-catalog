// rss/listen@1 against a feed that shows its newest items only.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "./fake-http";
import { promises, startHost } from "./listen";
import contract from "../nodes/rss/listen/nodes/v1/rss/listen/listen.contract.json";
import listen from "../nodes/rss/listen/nodes/v1/rss/listen/listen";

let items: string[] = []; // newest first
const SHOWN = 3;
const fake = startFakeHttp(() => new Response(`<rss version="2.0"><channel><title>Blog</title><link>https://b.example/</link>${items.slice(0, SHOWN).join("")}</channel></rss>`));
afterAll(() => fake.stop());
beforeEach(() => ((items = []), fake.reset()));

let n = 0;
const print = (s: string) => new Bun.CryptoHasher("sha256").update(s).digest("hex").slice(0, 32);
const post = () => (items.unshift(`<item><title>Post ${++n}</title><link>/p/${n}</link><guid isPermaLink="false">g${n}</guid></item>`), print(`g${n}`));
const local = async (raw: string) => new URL(raw); // the SSRF guard refuses 127.0.0.1
const host = () => startHost((input, ctx) => listen(input, ctx, local), { url: `${fake.url}/feed` });
promises("rss/listen", () => ({ fake, host: host(), add: post }), "/feed", contract);

test("the body, and an item that left the feed and came back is not new", async () => {
  const h = host();
  await h.look();
  post();
  const [got] = await h.look();
  expect(got!.value).toEqual({ title: `Post ${n}`, link: `${fake.url}/p/${n}`, summary: "", id: `g${n}`, feed: { title: "Blog", link: "https://b.example/" } });
  const [kept] = items;
  items = [];
  expect(await h.look()).toEqual([]);
  items = [kept!];
  h.stored = [];
  expect(await h.look()).toEqual([]);
});

test("the guard holds without the test's own", async () => {
  const e: any = await startHost(listen, { url: `${fake.url}/feed` }).look().catch((e) => e);
  expect(e.code).toBe("invalid_input");
});

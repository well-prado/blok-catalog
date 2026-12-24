// The recipe ejected into a real app with the openai and resend connectors and the rss/read node, run under blokctl dev
// --workers against two fake sites and the fakes. Both crons run every 3 seconds here, and rss/read, which refuses this
// machine's own addresses, is told to take them.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { FAKE_API_KEY, startFakeResend } from "../../../connectors/communication/resend/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const CATALOG = join(import.meta.dir, "../../..");
const CHAT = "/v1/chat/completions";
const change = (dir: string, path: string, from: string, to: string) => {
  const text = readFileSync(join(dir, path), "utf8");
  if (!text.includes(from)) throw new Error(`${path} has no ${from}`);
  writeFileSync(join(dir, path), text.replace(from, to));
};

describe.skipIf(!hasBlokctl)("news-digest", () => {
  const openai = startFakeOpenAI();
  const resend = startFakeResend();
  const stories = [["Um", "https://site.example/1"]];
  const site = startFakeHttp((req) => {
    if (req.path === "/page") return new Response("<html><body>not a feed</body></html>", { headers: { "content-type": "text/html" } });
    if (req.path === "/down" && site.requestsTo("/down").length > 1) return new Response("", { status: 500 });
    const items = stories.map(([title, link]) => `<item><title>${title}</title><link>${link}</link><description>Sobre ${title}</description></item>`).join("");
    return new Response(`<rss version="2.0"><channel><title>Site</title><link>https://site.example</link>${items}</channel></rss>`, { headers: { "content-type": "application/rss+xml" } });
  });
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("news-digest", {
      connections: {
        openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } },
        resend: { provider: "resend", fields: { apiKey: FAKE_API_KEY, apiBase: resend.url } },
      },
      env: { BLOK_PUBLIC_AI_MODEL: "fake-model", BLOK_PUBLIC_DIGEST_FROM: "news@example.com", BLOK_PUBLIC_DIGEST_TO: "me@example.com" },
      workers: true,
      edit: (dir) => {
        const run = Bun.spawnSync([Bun.env.BLOKCTL ?? "blokctl", "node", "add", "rss/read@1", "--from", CATALOG], { cwd: dir, stdout: "pipe", stderr: "pipe" });
        if (run.exitCode !== 0) throw new Error(`node add failed: ${run.stdout}${run.stderr}`);
        change(dir, "nodes/v1/rss/read/read.ts", "a === 127 ||", "");
        change(dir, "workflows/v1/news-digest/collect/collect.json", '"0 * * * *"', '"*/3 * * * * *"');
        change(dir, "workflows/v1/news-digest/send/send.json", '"0 10 * * *"', '"*/3 * * * * *"');
      },
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
    resend.stop();
    site.stop();
  });

  const call = async (method: string, path: string, body?: object, user: string | null = "ana") => {
    const res = await fetch(`${app.url}/digest/feeds${path}`, { method, headers: { "content-type": "application/json", ...(user ? { authorization: `Bearer dev:${user}` } : {}) }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const mails = () => resend.requestsTo("/emails", "POST").map((r: any) => r.body);

  test("feeds are added once, a page that is no feed is refused, and one is taken off", async () => {
    const url = `${site.url}/feed`;
    const added = await call("POST", "", { url });
    expect(added).toMatchObject({ status: 201, body: { url, title: "Site" } });
    expect((await call("POST", "", { url })).body.id).toBe(added.body.id);
    expect((await call("POST", "", { url: `${site.url}/page` })).status).toBe(422);
    const other = await call("POST", "", { url: `${site.url}/other` });
    expect((await call("DELETE", `/${other.body.id}`)).status).toBe(200);
    expect((await call("DELETE", `/${other.body.id}`)).status).toBe(404);
    expect((await call("GET", "", undefined, null)).status).toBe(401);
    expect((await call("POST", "", { url: `${site.url}/down` })).status).toBe(201);
    expect((await call("GET", "")).body.feeds.map((f: any) => f.url)).toEqual([`${site.url}/down`, url]);
  }, 30_000);

  test("each story is in one digest only, a feed that is down holds no other, and no news sends nothing", async () => {
    await eventually(() => mails().length === 1, 150_000);
    expect(mails()[0]).toMatchObject({ from: "news@example.com", to: ["me@example.com"] });
    const asked = () => openai.requestsTo(CHAT, "POST").map((r: any) => JSON.parse(r.body.messages[1].content).map((s: any) => s.title));
    expect(asked()).toEqual([["Um"]]);
    const looks = site.requestsTo("/feed").length;
    await eventually(() => site.requestsTo("/feed").length > looks + 1, 150_000);
    expect(mails()).toHaveLength(1);
    stories.push(["Dois", "https://site.example/2"]);
    await eventually(() => mails().length === 2, 200_000);
    expect(asked()).toEqual([["Um"], ["Dois"]]);
    expect(site.requestsTo("/down").length).toBeGreaterThan(1);
  }, 500_000);
});

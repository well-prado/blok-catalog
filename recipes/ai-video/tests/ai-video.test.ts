// The recipe ejected into a real app with the fal and blotato connectors, run under blokctl dev --workers against a fake
// fal, whose webhooks are signed with a key made here, and a fake Blotato.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const VIDEO = "https://fal.media/v.mp4";

describe.skipIf(!hasBlokctl)("ai-video", () => {
  const fal = startFakeHttp((req) =>
    req.path === "/.well-known/jwks.json" ? Response.json({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "k1" }] }) : Response.json({ request_id: "r1", queue_position: 0 }));
  const blotato = startFakeHttp((req) =>
    req.body.post.accountId === "gone" ? Response.json({ message: "account not found" }, { status: 404 }) : Response.json({ postSubmissionId: `s-${req.body.post.accountId}` }, { status: 201 }));
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("ai-video", {
      connections: {
        fal: { provider: "fal", fields: { apiKey: "fake", apiBase: fal.url } },
        blotato: { provider: "blotato", fields: { apiKey: "fake", apiBase: blotato.url } },
      },
      env: { BLOK_PUBLIC_APP_URL: "https://app.example.com", BLOK_PUBLIC_VIDEO_MODEL: "fal-ai/veo3/fast" },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    fal.stop();
    blotato.stop();
  });
  beforeEach(() => (fal.reset(), blotato.reset()));

  const call = async (method: string, path: string, body?: object, headers: Record<string, string> = {}, user = "ana") => {
    const res = await fetch(`${app.url}${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer dev:${user}`, ...headers }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const ask = async (key: string, ...accounts: string[]) => {
    const posts = accounts.map((accountId) => ({ accountId, platform: "youtube", target: { title: "Gato" } }));
    const got = await call("POST", "/videos", { prompt: "a cat surfing", caption: "Miau", posts }, { "idempotency-key": key });
    expect(got).toMatchObject({ status: 202, body: { status: "making" } });
    return got.body.id as string;
  };
  const started = async () => {
    const run = await eventually(() => fal.requestsTo("/fal-ai/veo3/fast", "POST")[0]);
    return { run, hook: new URL(run.query.get("fal_webhook")!) };
  };
  const answer = async (hook: URL, event: object, key = privateKey) => {
    const body = JSON.stringify(event);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signed = ["r1", "u1", timestamp, createHash("sha256").update(body).digest("hex")].join("\n");
    const headers = { "content-type": "application/json", "x-fal-webhook-request-id": "r1", "x-fal-webhook-user-id": "u1", "x-fal-webhook-timestamp": timestamp, "x-fal-webhook-signature": sign(null, Buffer.from(signed), key).toString("hex") };
    return (await fetch(`${app.url}${hook.pathname}${hook.search}`, { method: "POST", headers, body })).status;
  };
  const ok = { request_id: "r1", status: "OK", payload: { video: { url: VIDEO } } };

  test("the video goes to each account once, and one that refuses it holds no other", async () => {
    const id = await ask("k-1", "a1", "gone", "a2");
    expect(await ask("k-1", "a1", "gone", "a2")).toBe(id); // the same key asks for nothing new
    const { run, hook } = await started();
    expect(run.body).toEqual({ prompt: "a cat surfing" });
    expect(hook.origin + hook.pathname).toBe("https://app.example.com/webhooks/fal");
    expect(await answer(hook, ok)).toBe(200);
    expect(await answer(hook, ok)).toBe(200); // fal may send it again
    const done = await eventually(async () => {
      const { body } = await call("GET", `/videos/${id}`);
      return body.posts.length === 3 && body;
    }, 30_000);
    expect(done).toMatchObject({ status: "ready", url: VIDEO, error: null });
    expect(done.posts.map((p: any) => [p.accountId, p.status, p.postId, p.error])).toEqual([["a1", "created", "s-a1", null], ["a2", "created", "s-a2", null], ["gone", "failed", null, "not_found"]]);
    expect(blotato.requests).toHaveLength(3);
    expect(blotato.requests[0]!.body.post.content).toMatchObject({ text: "Miau", mediaUrls: [VIDEO], platform: "youtube" });
    expect(fal.requestsTo("/fal-ai/veo3/fast", "POST")).toHaveLength(1);
    expect((await call("GET", `/videos/${id}`, undefined, {}, "eve")).status).toBe(404);
  }, 60_000);

  test("a post whose answer was lost is not sent again", async () => {
    blotato.script({ path: "/posts", status: 502, body: {} });
    const id = await ask("k-4", "a1");
    expect(await answer((await started()).hook, ok)).toBe(200);
    const posts = await eventually(async () => {
      const { body } = await call("GET", `/videos/${id}`);
      return body.posts.length > 0 && body.posts;
    }, 30_000);
    expect(posts).toMatchObject([{ status: "maybe_created", postId: null, error: null }]);
    expect(blotato.requests).toHaveLength(1);
  }, 60_000);

  test("a webhook signed by another, or for no video of ours, changes nothing", async () => {
    const id = await ask("k-2", "a1");
    const { hook } = await started();
    expect(await answer(hook, ok, generateKeyPairSync("ed25519").privateKey)).toBe(401);
    expect(await answer(new URL("https://app.example.com/webhooks/fal?hook=guess"), ok)).toBe(200);
    expect((await call("GET", `/videos/${id}`)).body.status).toBe("making");
    expect(await answer(hook, { request_id: "r1", status: "ERROR", error: "Invalid status code: 422", payload: { detail: "no" } })).toBe(200);
    expect((await call("GET", `/videos/${id}`)).body).toMatchObject({ status: "failed", error: "Invalid status code: 422", posts: [] });
    expect(blotato.requests).toHaveLength(0);
  }, 60_000);

  test("a video fal refuses to start is failed; one asked without a key is not taken", async () => {
    fal.script({ path: "/fal-ai/veo3/fast", status: 401, body: { detail: "bad key" } });
    const id = await ask("k-3", "a1");
    await eventually(async () => (await call("GET", `/videos/${id}`)).body.status === "failed", 20_000);
    expect((await call("GET", `/videos/${id}`)).body.error).toBe("unauthorized");
    expect((await call("POST", "/videos", { prompt: "a cat", caption: "", posts: [{ accountId: "a1", platform: "tiktok", target: {} }] }, {}, "bia")).status).toBe(400);
  }, 60_000);
});

// The recipe ejected into a real app with the instagram connector, run under blokctl dev --workers against its fake.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { startFake } from "../../../connectors/social/instagram/fake/inbox";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

describe.skipIf(!hasBlokctl)("instagram-comment-to-dm", () => {
  const instagram = startFake();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("instagram-comment-to-dm", {
      connections: { instagram: { provider: "instagram", fields: { accessToken: "fake-instagram-accesstoken", appSecret: "fake-app", verifyToken: "fake-verify", apiBase: instagram.url } } },
      env: { BLOK_PUBLIC_IG_KEYWORD: "eu quero", BLOK_PUBLIC_IG_MESSAGE: "Aqui: https://example.com", BLOK_PUBLIC_IG_REPLY: "Te mandei no direct!" },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    instagram.stop();
  });

  const comment = async (id: string, text: string, { from = "9", secret = "fake-app" } = {}) => {
    const body = JSON.stringify({ object: "instagram", entry: [{ id: "17", time: 1770000000, changes: [{ field: "comments", value: { id, text, from: { id: from, username: "ana" }, media: { id: "m1" } } }] }] });
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    const res = await fetch(`${app.url}/webhooks/instagram`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": signature }, body });
    return res.status;
  };
  const messages = () => instagram.requestsTo("/me/messages").map((r) => r.body);

  test("Meta's check of the address: the challenge as plain text, 403 with another token", async () => {
    const check = (token: string) => fetch(`${app.url}/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=1158201444`);
    const res = await check("fake-verify");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toStartWith("text/plain");
    expect(await res.text()).toBe("1158201444");
    expect((await check("other")).status).toBe(403);
  });

  test("the keyword, sent twice by Meta: one message and one answer; any other comment: nothing", async () => {
    expect(await comment("c0", "Que lindo!")).toBe(200);
    expect(await comment("c7", "Eu quero!", { from: "17" })).toBe(200); // the account itself
    expect(await comment("c8", "Eu quero!", { secret: "forged" })).toBe(401);
    expect(await comment("c1", "EU  QUÉRO!!")).toBe(200);
    expect(await comment("c1", "EU  QUÉRO!!")).toBe(200);
    await eventually(() => instagram.requestsTo("/c1/replies").length);
    await Bun.sleep(1500);
    expect(messages()).toEqual([{ recipient: { comment_id: "c1" }, message: { text: "Aqui: https://example.com" } }]);
    expect(instagram.requestsTo("/c1/replies").map((r) => r.body)).toEqual([{ message: "Te mandei no direct!" }]);
  }, 30_000);
});

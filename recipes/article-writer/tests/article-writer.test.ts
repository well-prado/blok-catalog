// The recipe ejected into a real app with the openai, wordpress and resend connectors, run under blokctl dev --workers
// against their fakes.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { startFake as startFakeWordPress } from "../../../connectors/cms/wordpress/fake/server";
import { FAKE_KEY, startFakeOpenAI } from "../../../connectors/ai/openai/fake/server";
import { FAKE_API_KEY, startFakeResend } from "../../../connectors/communication/resend/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CHAT = "/v1/chat/completions";
const POSTS = "/wp-json/wp/v2/posts";
const article = {
  title: "Como <escolher> café", slug: "Como escolher café", excerpt: "O essencial.", cover: "Coffee beans on a table", coverAlt: "Grãos de café",
  html: '<h2>Grãos</h2><p onclick="x()">Prefira os frescos.</p><script>alert(1)</script>',
};
const written = { path: CHAT, body: { choices: [{ index: 0, message: { role: "assistant", content: JSON.stringify(article) }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } } };

describe.skipIf(!hasBlokctl)("article-writer", () => {
  const openai = startFakeOpenAI();
  const wordpress = startFakeWordPress();
  const resend = startFakeResend();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("article-writer", {
      connections: {
        openai: { provider: "openai", fields: { apiKey: FAKE_KEY, apiBase: `${openai.url}/v1` } },
        wordpress: { provider: "wordpress", fields: { siteUrl: wordpress.url, user: "fake-wordpress-user", appPassword: "fake-wordpress-apppassword" } },
        resend: { provider: "resend", fields: { apiKey: FAKE_API_KEY, apiBase: resend.url } },
      },
      env: { BLOK_PUBLIC_AI_MODEL: "fake-model", BLOK_PUBLIC_WORDPRESS_URL: "https://blog.example.com", BLOK_PUBLIC_MAIL_FROM: "blog@example.com", BLOK_PUBLIC_MAIL_TO: "editor@example.com" },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    openai.stop();
    wordpress.stop();
    resend.stop();
  });
  beforeEach(() => (openai.reset(), wordpress.reset(), resend.reset()));

  const call = async (method: string, path: string, body?: object, user = "ana") => {
    const res = await fetch(`${app.url}/articles${path}`, { method, headers: { "content-type": "application/json", authorization: `Bearer dev:${user}` }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const ended = (id: string) => eventually(async () => {
    const { body } = await call("GET", `/${id}`);
    return body.status !== "writing" && body;
  }, 40_000);

  test("writes the article and its cover into a WordPress draft, and e-mails the link", async () => {
    openai.script(written);
    const asked = await call("POST", "", { subject: "Como escolher café", notes: "Para quem está começando." });
    expect(asked).toMatchObject({ status: 202, body: { status: "writing" } });
    expect(await ended(asked.body.id)).toMatchObject({ status: "draft", title: article.title, postId: 12, error: null });
    await eventually(() => resend.requestsTo("/emails", "POST").length === 1);

    const [prompt] = openai.requestsTo(CHAT, "POST").map((r: any) => r.body.messages);
    expect(prompt[1].content).toBe("Subject: Como escolher café\n\nNotes: Para quem está começando.");
    const post = wordpress.requestsTo(POSTS, "POST")[0]!.body;
    expect(post).toMatchObject({ title: article.title, slug: "como-escolher-cafe", status: "draft", featured_media: 30, excerpt: "O essencial." });
    expect(post.content).toContain("<p>Prefira os frescos.</p>");
    expect(post.content).not.toContain("script");
    const mail: any = resend.requestsTo("/emails", "POST")[0]!.body;
    expect(mail).toMatchObject({ from: "blog@example.com", to: ["editor@example.com"] });
    expect(mail.html).toContain("https://blog.example.com/wp-admin/post.php?post=12&amp;action=edit");
    expect(mail.html).toContain("Como &lt;escolher&gt; café");
    expect((await call("GET", `/${asked.body.id}`, undefined, "eve")).status).toBe(404);
  }, 60_000);

  test("while WordPress is down only its step is tried again: the article is written once", async () => {
    openai.script(written);
    wordpress.script({ path: "/wp-json/wp/v2/media", status: 429, headers: { "retry-after": "1" }, body: { code: "slow", message: "slow down" } });
    const { body } = await call("POST", "", { subject: "Outro", notes: "" });
    expect(await ended(body.id)).toMatchObject({ status: "draft" });
    expect(openai.requestsTo(CHAT, "POST")).toHaveLength(1);
    expect(wordpress.requestsTo(POSTS, "POST")).toHaveLength(1);
  }, 60_000);

  test("when the answer to a write is lost it is not repeated: no cover, or a draft to look for", async () => {
    openai.script(written, written);
    wordpress.script({ path: "/wp-json/wp/v2/media", status: 502, body: {} });
    const noCover = await call("POST", "", { subject: "Sem capa", notes: "" });
    expect(await ended(noCover.body.id)).toMatchObject({ status: "draft", postId: 12 });
    expect(wordpress.requestsTo(POSTS, "POST")[0]!.body.featured_media).toBe(0);
    wordpress.script({ path: POSTS, status: 502, body: {} });
    const unsure = await call("POST", "", { subject: "Talvez", notes: "" });
    expect(await ended(unsure.body.id)).toMatchObject({ status: "failed", error: "maybe_created" });
    expect(wordpress.requestsTo(POSTS, "POST")).toHaveLength(2);
  }, 60_000);

  test("a refusal for good says why, and no draft is made", async () => {
    openai.script({ path: CHAT, status: 401, body: { error: { message: "bad key" } } });
    const { body } = await call("POST", "", { subject: "Outro", notes: "" });
    expect(await ended(body.id)).toMatchObject({ status: "failed", error: "unauthorized", postId: null });
    expect(wordpress.requests).toHaveLength(0);
  }, 60_000);
});

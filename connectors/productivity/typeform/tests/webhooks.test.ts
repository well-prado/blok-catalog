// typeform/ensure-webhook@1 and delete-webhook@1 against a fake that keeps one webhook for each tag, as Typeform does.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { startFakeHttp } from "../../../../kit/fake-http";
import remove from "../nodes/v1/typeform/delete-webhook/delete-webhook";
import ensure from "../nodes/v1/typeform/ensure-webhook/ensure-webhook";

const hooks = new Map<string, any>();
const fake = startFakeHttp((req) => {
  const tag = req.path.match(/^\/forms\/abc\/webhooks\/([^/]+)$/)?.[1];
  if (!tag || (req.method !== "PUT" && !hooks.has(tag))) return Response.json({ code: "WEBHOOK_NOT_FOUND", description: "not found" }, { status: 404 });
  if (req.method === "PUT") hooks.set(tag, req.body);
  if (req.method === "DELETE") hooks.delete(tag);
  return req.method === "DELETE" ? new Response(null, { status: 204 }) : Response.json({ tag, url: hooks.get(tag).url });
});
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  hooks.clear();
});
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step", attempt: 1, stepStarts: 1,
  connections: { typeform: { token: "fake-token", webhookSecret: "fake-signing", apiBase: fake.url, ...over } },
});
const ask = { formId: "abc", tag: "production", url: "https://app.example.com/hooks" };

test("publishing twice leaves one, a new domain moves it, and a preview has its own", async () => {
  expect(await ensure(ask, ctx())).toEqual({ status: "created", webhookId: "production" });
  expect(await ensure(ask, ctx())).toEqual({ status: "updated", webhookId: "production" });
  await ensure({ ...ask, url: "https://new.example.com/hooks" }, ctx());
  await ensure({ ...ask, tag: "preview", url: "https://preview.example.com/hooks" }, ctx());
  expect([...hooks].map(([tag, h]) => [tag, h.url, h.secret, h.enabled])).toEqual([
    ["production", "https://new.example.com/hooks", "fake-signing", true],
    ["preview", "https://preview.example.com/hooks", "fake-signing", true],
  ]);
});

test("deletes by tag; what is not there is already deleted", async () => {
  await ensure(ask, ctx());
  expect(await remove(ask, ctx())).toEqual({ deleted: 1 });
  expect(await remove(ask, ctx())).toEqual({ deleted: 0 });
});

test("no secret, or an address that is not https: nothing is asked", async () => {
  expect((await ensure(ask, ctx({ webhookSecret: undefined })).catch((e: any) => e)).message).toContain("webhookSecret");
  expect((await ensure({ ...ask, url: "http://app.example.com" }, ctx()).catch((e: any) => e)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test.each([[401, "unauthorized"], [403, "forbidden"], [429, "rate_limited"], [500, "upstream_unavailable"]])("%i is %s", async (status, code) => {
  fake.script({ path: "/forms/abc/webhooks/production", status, headers: { "retry-after": "60" }, body: {}, times: 5 });
  const e: any = await ensure(ask, ctx()).catch((e) => e);
  expect(e.code).toBe(code);
  expect(e.message).not.toContain("fake-");
});

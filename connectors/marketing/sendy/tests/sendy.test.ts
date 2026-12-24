// The sendy nodes against the fake Sendy: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import subscribe from "../nodes/v1/sendy/subscribe/subscribe";
import subscribeContract from "../nodes/v1/sendy/subscribe/subscribe.contract.json";
import unsubscribe from "../nodes/v1/sendy/unsubscribe/unsubscribe";
import unsubscribeContract from "../nodes/v1/sendy/unsubscribe/unsubscribe.contract.json";
import createCampaign from "../nodes/v1/sendy/create-campaign/create-campaign";
import createCampaignContract from "../nodes/v1/sendy/create-campaign/create-campaign.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-sendy-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { sendy: { ...conn, url: fake.url } },
  ...over,
});

describe("sendy/subscribe@1", () => {
  const input = { listId: "L1", email: "ada@example.com", name: "Ada" };

  test("POST /subscribe: what it sends and what it answers", async () => {
    const out = await subscribe(input as any, ctx());
    expect(out).toEqual({ status: "subscribed" } as any);
    fits(out, subscribeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/subscribe");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ list: "L1", email: "ada@example.com", name: "Ada", api_key: "fake-sendy-apikey", boolean: "true" });
  });

  test.each([["Invalid API key", "unauthorized"], ["Invalid email address.", "invalid_input"], ["Invalid list ID.", "not_found"], ["Bounced email address.", "provider_rejected"]])("%s: %s", async (body, code) => {
    fake.script({ path: "/subscribe", body, headers: { "content-type": "text/plain" } });
    expect((await failure(subscribe(input as any, ctx()), subscribeContract, conn)).code).toBe(code);
  });

  test("somebody who is there already is fine", async () => {
    fake.script({ path: "/subscribe", body: "Already subscribed.", headers: { "content-type": "text/plain" } });
    expect(await subscribe(input as any, ctx())).toEqual({ status: "already_subscribed" });
  });
});

describe("sendy/unsubscribe@1", () => {
  const input = { listId: "L1", email: "ada@example.com" };

  test("POST /unsubscribe: what it sends and what it answers", async () => {
    const out = await unsubscribe(input as any, ctx());
    expect(out).toEqual({ unsubscribed: true } as any);
    fits(out, unsubscribeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/unsubscribe");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ list: "L1", email: "ada@example.com", api_key: "fake-sendy-apikey", boolean: "true" });
  });
});

describe("sendy/create-campaign@1", () => {
  const input = { fromName: "Acme", fromEmail: "news@example.com", subject: "News", html: "<p>Hi</p>", brandId: "1" };

  test("POST /api/campaigns/create.php: what it sends and what it answers", async () => {
    const out = await createCampaign(input as any, ctx());
    expect(out).toEqual({ status: "drafted" } as any);
    fits(out, createCampaignContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/campaigns/create.php");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ from_name: "Acme", from_email: "news@example.com", reply_to: "news@example.com", title: "News", subject: "News", html_text: "<p>Hi</p>", brand_id: "1", send_campaign: "0", api_key: "fake-sendy-apikey", boolean: "true" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createCampaign(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createCampaignContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [subscribe, { listId: "L1", email: "ada@example.com", name: "Ada" }, subscribeContract, "/subscribe"],
  [unsubscribe, { listId: "L1", email: "ada@example.com" }, unsubscribeContract, "/unsubscribe"],
  [createCampaign, { fromName: "Acme", fromEmail: "news@example.com", subject: "News", html: "<p>Hi</p>", brandId: "1" }, createCampaignContract, "/api/campaigns/create.php"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { sendy: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});

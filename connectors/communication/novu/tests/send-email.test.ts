// novu/send-email@1 against the fake Novu API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { ENDS, FAKE_API_KEY, startFakeNovu } from "../fake/server";
import contract from "../nodes/v1/novu/send-email/send-email.contract.json";
import execute from "../nodes/v1/novu/send-email/send-email";

const fake = startFakeNovu();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const TRIGGER = "/v1/events/trigger";
const ctx = (over: object = {}, conn: object = {}) => ({ stepKey: "run_1:mail", stepStarts: 1, connections: { novu: { apiKey: FAKE_API_KEY, apiBase: fake.url, ...conn } }, ...over });
const letter = { workflow: "invoice-due", name: "Invoice due", to: "ana@example.com", subject: "Due", text: "Tomorrow", waitMs: 0 };
const events = () => fake.requestsTo(TRIGGER, "POST");

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_API_KEY);
  return e as Error & { code: string; retryAfterMs?: number };
}

test("the first e-mail of a kind makes its workflow; the next ones find it", async () => {
  expect(await execute({ ...letter, waitMs: 2000 }, ctx())).toEqual({ status: "sent", key: "run_1:mail", messageId: "re_1" });
  expect(fake.requestsTo("/v2/workflows", "POST")[0]!.body).toMatchObject({ name: "Invoice due", workflowId: "invoice-due", steps: [{ type: "email" }] });
  await execute({ ...letter, waitMs: 2000 }, ctx({ stepKey: "run_2:mail" }));
  expect(fake.requestsTo("/v2/workflows", "POST")).toHaveLength(1);
  expect(events().at(-1)!.body).toMatchObject({ name: "invoice-due", to: { subscriberId: "ana@example.com", email: "ana@example.com" }, transactionId: "run_2:mail" });
});

test("the same key is one e-mail, in another run too", async () => {
  fake.addWorkflow("invoice-due");
  await execute({ ...letter, key: "invoice:7" }, ctx());
  expect(await execute({ ...letter, key: "invoice:7" }, ctx({ stepKey: "run_9:mail" }))).toMatchObject({ status: "sent", key: "invoice:7" });
  expect(events()).toHaveLength(1);
});

test("a text goes as HTML: escaped, with its lines and links, and Novu finds nothing to run in it", async () => {
  fake.addWorkflow("invoice-due");
  await execute({ ...letter, text: "<b> {{subscriber.email}} {% if a %}\nhttps://a.example/x?b=1&c=2.", replyTo: "help@example.com", subscriberId: "u1" }, ctx());
  const { payload, overrides, to } = events()[0]!.body;
  expect(payload.html).toContain('&lt;b&gt; &#123;{subscriber.email}} &#123;% if a %}<br>\n<a href="https://a.example/x?b=1&amp;c=2">');
  expect(payload.html).not.toMatch(/\{[{%]/);
  expect(overrides).toEqual({ email: { replyTo: "help@example.com" } });
  expect(to).toEqual({ subscriberId: "u1", email: "ana@example.com" });
  await execute({ ...letter, html: "<p>{{{a}}}</p>" }, ctx({ stepKey: "2" }));
  expect(events()[1]!.body.payload.html).toBe("<p>&#123;&#123;{a}}}</p>");
});

test("a twin workflow, of two first e-mails at once, is taken away", async () => {
  fake.script({ path: TRIGGER, status: 422, body: { message: "workflow_not_found" } });
  fake.addWorkflow("invoice-due");
  await execute(letter, ctx());
  expect(fake.workflows()).toEqual(["invoice-due"]);
});

test("another one is making the workflow: the refusal does not matter once it is there", async () => {
  fake.script({ path: TRIGGER, status: 422, body: { message: "workflow_not_found" } }, { path: "/v2/workflows", status: 409, body: { message: "Somebody else changed it" } });
  fake.addWorkflow("invoice-due");
  expect((await execute({ ...letter, waitMs: 2000 }, ctx())).status).toBe("sent");
});

describe("what became of it", () => {
  beforeEach(() => fake.addWorkflow("invoice-due"));
  const after = (end: keyof typeof ENDS) => (fake.next(ENDS[end]), execute({ ...letter, waitMs: 600 }, ctx()));

  test("a delay or a digest holds it: accepted", async () => expect(await after("delayed")).toEqual({ status: "accepted", key: "run_1:mail" }));
  test("a rule of the workflow leaves it out: skipped", async () => expect(await after("skipped")).toEqual({ status: "skipped", key: "run_1:mail" }));
  test("the provider did not answer: maybe_sent, with Novu's words", async () => expect(await after("unanswered")).toMatchObject({ status: "maybe_sent", why: "The provider did not answer in time" }));
  test("the provider refused it: provider_rejected", async () => {
    const e = await failure(after("refused"));
    expect([e.code, e.message]).toEqual(["provider_rejected", expect.stringContaining("The domain is not verified")]);
  });
  test("Novu has no provider to send with: provider_rejected", async () => expect((await failure(after("noProvider"))).code).toBe("provider_rejected"));
});

describe("a lost answer", () => {
  beforeEach(() => fake.addWorkflow("invoice-due"));

  test("of the hand over, when Novu has the e-mail: it goes on", async () => {
    await execute(letter, ctx());
    fake.script({ path: "/v1/notifications", body: { data: [] } }, { path: TRIGGER, drop: true });
    expect((await execute(letter, ctx())).status).toBe("sent");
    expect(events()).toHaveLength(2);
  });

  test("and Novu does not know it: timeout, and the retry looks again before it hands it over", async () => {
    fake.script({ path: TRIGGER, drop: true });
    expect((await failure(execute(letter, ctx()))).code).toBe("timeout");
    expect((await execute({ ...letter, waitMs: 2000 }, ctx({ stepStarts: 2 }))).status).toBe("sent");
    expect(events()).toHaveLength(2);
  }, 15_000);

  test("a second start that cannot ask says timeout: the first may have handed it over", async () => {
    expect((await failure(execute(letter, ctx({ stepStarts: 2 }, { apiBase: "http://127.0.0.1:1" })))).code).toBe("timeout");
  });
});

describe("errors: nothing was sent", () => {
  test("Novu is down: upstream_unavailable", async () => {
    expect((await failure(execute(letter, ctx({}, { apiBase: "http://127.0.0.1:1" })))).code).toBe("upstream_unavailable");
    fake.script({ path: "/v1/notifications", status: 503, body: { message: "no" } });
    expect((await failure(execute(letter, ctx()))).code).toBe("upstream_unavailable");
  });
  test("no key, or a wrong one: unauthorized", async () => {
    expect((await failure(execute(letter, ctx({ connections: {} })))).code).toBe("unauthorized");
    expect((await failure(execute(letter, ctx({}, { apiKey: "other" })))).code).toBe("unauthorized");
  });
  test.each([[402, "quota_exceeded"], [403, "forbidden"], [422, "invalid_input"]])("HTTP %i: %s", async (status, code) => {
    fake.script({ path: TRIGGER, status, body: { message: "no" } });
    expect((await failure(execute(letter, ctx()))).code).toBe(code);
  });
  test("429: rate_limited, with how long to wait", async () => {
    fake.script({ path: TRIGGER, status: 429, headers: { "retry-after": "7" }, body: { message: "slow down" } });
    expect(await failure(execute(letter, ctx()))).toMatchObject({ code: "rate_limited", retryAfterMs: 7000 });
  });
  test("a workflow that is off: provider_rejected", async () => {
    fake.script({ path: TRIGGER, status: 201, body: { data: { status: "trigger_not_active" } } });
    expect((await failure(execute(letter, ctx()))).code).toBe("provider_rejected");
  });
  test("a page answers, not the API: not_found", async () => {
    fake.script({ path: "/v1/notifications", headers: { "content-type": "text/html" }, body: "<html>" });
    expect((await failure(execute(letter, ctx()))).code).toBe("not_found");
  });
  test("no body: invalid_input", async () => expect((await failure(execute({ ...letter, text: undefined }, ctx()))).code).toBe("invalid_input"));
});

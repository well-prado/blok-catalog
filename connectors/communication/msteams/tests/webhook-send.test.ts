// msteams/webhook-send@1 against the fake Teams webhooks: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_SIG, LEGACY_PATH, WORKFLOW_PATH, startFakeTeams } from "../fake/server";
import contract from "../nodes/v1/msteams/webhook-send/webhook-send.contract.json";
import execute, { networkError } from "../nodes/v1/msteams/webhook-send/webhook-send";

const fake = startFakeTeams();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.posted.length = 0;
});

const ctx = (over: Record<string, unknown> = {}, webhookUrl = fake.workflowUrl) => ({
  runId: "run_1",
  stepKey: "run_1:notify",
  attempt: 1,
  stepStarts: 1,
  connections: { msteams: { webhookUrl } },
  ...over,
});

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_SIG);
  expect(String(e.message)).not.toContain(fake.url);
  return e as Error & { code: string };
}
function fitsContract(out: object) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

test("implements chat/post@1", () => {
  expect(contract.implements).toBe("chat/post@1");
  for (const k of ["channel", "text", "blocks", "threadId"]) expect(Object.keys(contract.input.properties)).toContain(k);
  for (const k of ["id", "provider"]) expect(Object.keys(contract.output.properties)).toContain(k);
});

test("text: posts one Adaptive Card message to a Workflows webhook (202)", async () => {
  const out = await execute({ text: "Deploy **done**" }, ctx());
  expect(out).toEqual({ status: "sent", provider: "msteams", id: "run_1:notify" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: WORKFLOW_PATH });
  expect(req.query.get("sig")).toBe(FAKE_SIG);
  expect(req.headers.get("content-type")).toContain("application/json");
  expect(req.body).toEqual({
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          fallbackText: "Deploy **done**",
          body: [{ type: "TextBlock", text: "Deploy **done**", wrap: true }],
        },
      },
    ],
  });
});

test("a legacy incoming webhook (200 \"1\") takes the same message", async () => {
  const out = await execute({ text: "hi" }, ctx({}, fake.legacyUrl));
  expect(out).toMatchObject({ status: "sent", provider: "msteams" });
  expect(fake.requests[0]!.path).toBe(LEGACY_PATH);
  expect(fake.posted).toHaveLength(1);
});

test("blocks: the card's body is the given Adaptive Card elements, text its fallback", async () => {
  const blocks = [{ type: "TextBlock", text: "Order #42", weight: "Bolder" }, { type: "FactSet", facts: [{ title: "Total", value: "R$ 10,00" }] }];
  await execute({ text: "Order #42 paid", blocks }, ctx());
  expect(fake.posted[0]).toMatchObject({ type: "AdaptiveCard", fallbackText: "Order #42 paid", body: blocks });
});

test("card: a whole Adaptive Card is sent as it is", async () => {
  const card = { type: "AdaptiveCard", version: "1.5", body: [{ type: "TextBlock", text: "x" }], actions: [{ type: "Action.OpenUrl", title: "Open", url: "https://example.com" }] };
  await execute({ text: "x", card }, ctx());
  expect(fake.posted[0]).toEqual(card);
});

test("outside a run the id is a fresh uuid (Teams webhooks answer no message id)", async () => {
  const out: any = await execute({ text: "hi" }, ctx({ stepStarts: null, stepKey: null }));
  expect(out.status).toBe("sent");
  expect(out.id).toMatch(/^[0-9a-f-]{36}$/);
});

test("a step that started before posts nothing and answers maybe_sent", async () => {
  const out = await execute({ text: "hi" }, ctx({ stepStarts: 2 }));
  expect(out).toEqual({ status: "maybe_sent", provider: "msteams", id: "run_1:notify" });
  fitsContract(out);
  expect(fake.requests).toHaveLength(0);
});

test("channel is accepted and ignored: the webhook URL picks the channel", async () => {
  expect(await execute({ text: "hi", channel: "general" }, ctx())).toMatchObject({ status: "sent" });
});

describe("errors", () => {
  test("no webhookUrl in the connection: unauthorized, nothing sent", async () => {
    expect((await failure(execute({ text: "hi" }, ctx({ connections: { msteams: {} } })))).code).toBe("unauthorized");
  });

  test("a webhookUrl that is not https (outside loopback): invalid_input, and the URL is not in the message", async () => {
    const e = await failure(execute({ text: "hi" }, ctx({}, "http://example.com/webhookb2/x?sig=leak-me")));
    expect(e.code).toBe("invalid_input");
    expect(e.message).not.toContain("leak-me");
  });

  test("threadId: invalid_input (a webhook cannot reply in a thread), nothing sent", async () => {
    expect((await failure(execute({ text: "hi", threadId: "1700000000" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong sig: unauthorized, and neither the sig nor the URL is in the message", async () => {
    const e = await failure(execute({ text: "hi" }, ctx({}, fake.workflowUrl.replace(FAKE_SIG, "wrong-sig"))));
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-sig");
  });

  test("a deleted flow or webhook: not_found", async () => {
    expect((await failure(execute({ text: "hi" }, ctx({}, `${fake.url}/workflows/gone/triggers/manual/paths/invoke?sig=x`)))).code).toBe("not_found");
  });

  test("400: invalid_input, in Teams' words", async () => {
    fake.script({ path: WORKFLOW_PATH, status: 400, body: { error: { code: "InvalidTemplate", message: "Unable to process template" } } });
    const e = await failure(execute({ text: "hi" }, ctx()));
    expect(e).toMatchObject({ code: "invalid_input", message: "Unable to process template (InvalidTemplate)" });
  });

  test("403: forbidden", async () => {
    fake.script({ path: WORKFLOW_PATH, status: 403 });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("forbidden");
  });

  test("413: invalid_input (the card is too large)", async () => {
    fake.script({ path: WORKFLOW_PATH, status: 413 });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("invalid_input");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: WORKFLOW_PATH, status: 429 });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("rate_limited");
  });

  test("a legacy webhook's 200 that carries Teams' own 429: rate_limited", async () => {
    fake.script({ path: LEGACY_PATH, status: 200, body: "Microsoft Teams endpoint returned HTTP error 429 with ContextId tcid=0" });
    expect((await failure(execute({ text: "hi" }, ctx({}, fake.legacyUrl)))).code).toBe("rate_limited");
  });

  test("a legacy webhook's 200 with any other failure text: provider_rejected", async () => {
    fake.script({ path: LEGACY_PATH, status: 200, body: "Webhook message delivery failed with error: Microsoft Teams endpoint returned HTTP error 403" });
    expect((await failure(execute({ text: "hi" }, ctx({}, fake.legacyUrl)))).code).toBe("provider_rejected");
  });

  test("a 5xx: upstream_unavailable, the message may have been posted", async () => {
    fake.script({ path: WORKFLOW_PATH, status: 502 });
    const e = await failure(execute({ text: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been posted");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: WORKFLOW_PATH, drop: true });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ text: "hi" }, ctx({}, "http://127.0.0.1:1/workflows/x?sig=s")))).code).toBe("upstream_unavailable");
  });

  test("a fetch that timed out: timeout, not retried (no idempotency key)", () => {
    expect((networkError(new DOMException("The operation timed out.", "TimeoutError")) as any).code).toBe("timeout");
    expect(contract.retryable).toEqual(["rate_limited", "upstream_unavailable"]);
  });
});

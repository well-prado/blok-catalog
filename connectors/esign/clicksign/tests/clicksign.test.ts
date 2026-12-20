// clicksign nodes against the fake Clicksign API v3: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, WEBHOOK_SECRET, sign, startFakeClicksign } from "../fake/server";
import { limits } from "../nodes/v1/clicksign/lib/client";
import sendContract from "../nodes/v1/clicksign/send/send.contract.json";
import send from "../nodes/v1/clicksign/send/send";
import statusContract from "../nodes/v1/clicksign/status/status.contract.json";
import status from "../nodes/v1/clicksign/status/status";
import verifyContract from "../nodes/v1/clicksign/verify-webhook/verify-webhook.contract.json";
import verifyWebhook from "../nodes/v1/clicksign/verify-webhook/verify-webhook";

const fake = startFakeClicksign();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.envelopes.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ accessToken: FAKE_TOKEN, webhookSecret: WEBHOOK_SECRET, apiBase: fake.url, ...over });
const ctx = (over: Record<string, unknown> = {}, clicksign: Record<string, unknown> = conn()) => ({
  runId: "run_1",
  stepKey: "run_1:sign",
  attempt: 1,
  stepStarts: 1,
  connections: { clicksign },
  ...over,
});

async function failure(p: Promise<unknown>, contract: { errors: string[] }, token = FAKE_TOKEN) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(token);
  return e as Error & { code: string };
}

function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

const PDF = Buffer.from("%PDF-1.4 fake").toString("base64");
const input = {
  document: { filename: "contrato.pdf", contentBase64: PDF },
  signers: [
    { name: "Ana", email: "ana@example.com", phone: "+5511999998888" },
    { name: "Bia", email: "bia@example.com" },
  ],
  name: "Contrato 42",
  message: "Por favor, assine.",
  deadline: "2027-01-31T23:59:59-03:00",
  locale: "pt-BR" as const,
};

describe("send", () => {
  test("creates the envelope, its document, signers and requirements, then activates it", async () => {
    const out = await send(input, ctx());
    expect(out).toEqual({ envelopeId: expect.any(String), status: "sent", providerStatus: "running" });
    fitsContract(out, sendContract);
    const calls = fake.requests.map((r) => `${r.method} ${r.path.replace(out.envelopeId, ":id")}`);
    expect(calls).toEqual([
      "POST /api/v3/envelopes",
      "POST /api/v3/envelopes/:id/documents",
      "POST /api/v3/envelopes/:id/signers",
      "POST /api/v3/envelopes/:id/requirements",
      "POST /api/v3/envelopes/:id/requirements",
      "POST /api/v3/envelopes/:id/signers",
      "POST /api/v3/envelopes/:id/requirements",
      "POST /api/v3/envelopes/:id/requirements",
      "PATCH /api/v3/envelopes/:id",
    ]);
    for (const r of fake.requests) {
      expect(r.headers.get("authorization")).toBe(FAKE_TOKEN);
      expect(r.headers.get("content-type")).toBe("application/vnd.api+json");
    }
    const [create, doc, signer, agree, evidence] = fake.requests;
    expect(create!.body).toEqual({
      data: {
        type: "envelopes",
        attributes: {
          name: "Contrato 42",
          locale: "pt-BR",
          auto_close: true,
          block_after_refusal: true,
          default_message: "Por favor, assine.",
          deadline_at: "2027-01-31T23:59:59-03:00",
          metadata: { blok_step_key: "run_1:sign" },
        },
      },
    });
    expect(doc!.body.data.attributes).toEqual({ filename: "contrato.pdf", content_base64: `data:application/pdf;base64,${PDF}` });
    expect(signer!.body.data.attributes).toMatchObject({ name: "Ana", email: "ana@example.com", phone_number: "+5511999998888" });
    expect(agree!.body.data.attributes).toEqual({ action: "agree", role: "sign" });
    expect(evidence!.body.data.attributes).toEqual({ action: "provide_evidence", auth: "email" });
    expect(fake.requests.at(-1)!.body).toEqual({ data: { id: out.envelopeId, type: "envelopes", attributes: { status: "running" } } });
    expect(fake.envelopes.get(out.envelopeId)!.attributes.status).toBe("running");
  });

  test("a step that started before and had activated its envelope answers it, sending nothing", async () => {
    const first = await send(input, ctx());
    fake.reset();
    const again = await send(input, ctx({ stepStarts: 2, attempt: 2 }));
    expect(again).toEqual(first);
    expect(fake.requests.map((r) => r.method)).toEqual(["GET"]);
    expect(fake.requests[0]!.query.get("filter[name]")).toBe("Contrato 42");
    expect(fake.envelopes.size).toBe(1);
  });

  test("a step that started before and left a half-built draft deletes it and builds the envelope again", async () => {
    fake.script({ method: "POST", path: "/api/v3/envelopes/*/signers", drop: true });
    fake.script({ method: "DELETE", path: "/api/v3/envelopes/*", drop: true }); // the cleanup is lost too, as in a crash
    await failure(send(input, ctx()), sendContract);
    const [left] = [...fake.envelopes.values()];
    expect(left!.attributes.status).toBe("draft");
    const again = await send(input, ctx({ stepStarts: 2, attempt: 2 }));
    expect(again.status).toBe("sent");
    expect(fake.envelopes.has(left!.id)).toBe(false);
    expect([...fake.envelopes.values()].map((e) => e.attributes.status)).toEqual(["running"]);
  });

  test("a step that started before but made no envelope builds it", async () => {
    const out = await send(input, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("sent");
    expect(fake.requests[0]!.method).toBe("GET");
  });

  test("an envelope of another step with the same name is left alone", async () => {
    await send(input, ctx({ stepKey: "run_0:sign" }));
    await send(input, ctx({ stepStarts: 2 }));
    expect(fake.envelopes.size).toBe(2);
  });

  test("a refusal after the envelope was made deletes the draft and answers the refusal", async () => {
    const e = await failure(send({ ...input, signers: [{ name: "X", email: "not-an-email" }] }, ctx()), sendContract);
    expect(e).toMatchObject({ code: "invalid_input", message: "Email não é válido (/data/attributes/email)" });
    expect(fake.envelopes.size).toBe(0);
    expect(fake.requests.at(-1)!.method).toBe("DELETE");
  });

  test("no token: a configuration error, nothing sent", async () => {
    const e: any = await send(input, ctx({}, { apiBase: fake.url })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("no signers: invalid_input before calling", async () => {
      expect((await failure(send({ ...input, signers: [] }, ctx()), sendContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("a wrong token: unauthorized, and the message does not carry it", async () => {
      expect((await failure(send(input, ctx({}, conn({ accessToken: "wrong-token-123" }))), sendContract, "wrong-token-123")).code).toBe("unauthorized");
    });

    test("402: quota_exceeded; 403: forbidden; 404: not_found; 409: conflict", async () => {
      for (const [status, code] of [[402, "quota_exceeded"], [403, "forbidden"], [404, "not_found"], [409, "conflict"]] as const) {
        fake.script({ method: "POST", path: "/api/v3/envelopes", status, body: { errors: [{ status: String(status), detail: "no" }] } });
        expect((await failure(send(input, ctx()), sendContract)).code).toBe(code);
      }
    });

    test("429: rate_limited with Retry-After", async () => {
      fake.script({ method: "POST", path: "/api/v3/envelopes", status: 429, body: { errors: [{ status: "429", title: "Too Many Requests" }] } });
      const e = await failure(send(input, ctx()), sendContract);
      expect(e.code).toBe("rate_limited");
      expect(e.message).toContain("retry after");
    });

    test("a 5xx on activation: upstream_unavailable, it may have been sent, and the envelope is kept", async () => {
      fake.script({ method: "PATCH", path: "/api/v3/envelopes/*", status: 503 });
      const e = await failure(send(input, ctx()), sendContract);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("may have been activated");
      expect(fake.envelopes.size).toBe(1);
    });

    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(send(input, ctx({}, conn({ apiBase: "http://127.0.0.1:1" }))), sendContract)).code).toBe("upstream_unavailable");
    });

    test("no answer in time: timeout", async () => {
      const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
      const was = limits.timeoutMs;
      limits.timeoutMs = 100;
      try {
        expect((await failure(send(input, ctx({}, conn({ apiBase: `http://127.0.0.1:${slow.port}` }))), sendContract)).code).toBe("timeout");
      } finally {
        limits.timeoutMs = was;
        slow.stop(true);
      }
    });
  });
});

describe("status", () => {
  test("maps each Clicksign status to the common one and keeps Clicksign's", async () => {
    const { envelopeId } = await send(input, ctx());
    for (const [providerStatus, common] of [["running", "sent"], ["closed", "signed"], ["canceled", "canceled"], ["draft", "draft"]]) {
      fake.envelopes.get(envelopeId)!.attributes.status = providerStatus;
      const out = await status({ envelopeId }, ctx());
      expect(out).toEqual<object>({ envelopeId, status: common, providerStatus, name: "Contrato 42", deadline: "2027-01-31T23:59:59-03:00" });
      fitsContract(out, statusContract);
    }
  });

  test("an unknown envelope: not_found; a wrong token: unauthorized", async () => {
    expect((await failure(status({ envelopeId: "nope" }, ctx()), statusContract)).code).toBe("not_found");
    expect((await failure(status({ envelopeId: "nope" }, ctx({}, conn({ accessToken: "bad-token-1" }))), statusContract, "bad-token-1")).code).toBe("unauthorized");
  });

  test("403, 422, 429 and 5xx", async () => {
    fake.script(
      { path: "/api/v3/envelopes/*", status: 403, body: { errors: [{ detail: "Conta bloqueada" }] } },
      { path: "/api/v3/envelopes/*", status: 422, body: { errors: [{ detail: "id inválido" }] } },
      { path: "/api/v3/envelopes/*", status: 429 },
      { path: "/api/v3/envelopes/*", status: 500 },
    );
    for (const code of ["forbidden", "invalid_input", "rate_limited", "upstream_unavailable"]) {
      expect((await failure(status({ envelopeId: "x" }, ctx()), statusContract)).code).toBe(code);
    }
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(status({ envelopeId: "x" }, ctx({}, conn({ apiBase: "http://127.0.0.1:1" }))), statusContract)).code).toBe("upstream_unavailable");
  });

  test("no answer in time: timeout", async () => {
    const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    const was = limits.timeoutMs;
    limits.timeoutMs = 100;
    try {
      expect((await failure(status({ envelopeId: "x" }, ctx({}, conn({ apiBase: `http://127.0.0.1:${slow.port}` }))), statusContract)).code).toBe("timeout");
    } finally {
      limits.timeoutMs = was;
      slow.stop(true);
    }
  });
});

describe("verify-webhook", () => {
  const body = JSON.stringify({ event: { name: "auto_close", occurred_at: "2026-12-20T10:00:00-03:00", data: {} }, envelope: { key: "abc" } });

  test("Content-Hmac over the raw body verifies, answering the event and the body", async () => {
    const out = await verifyWebhook({ payload: body, signature: sign(body) }, ctx());
    expect(out).toEqual({ valid: true, event: "auto_close", payload: JSON.parse(body) });
    fitsContract(out, verifyContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("a changed body, another secret, no prefix, no signature: valid false and nothing else", async () => {
    const bare = sign(body).slice("sha256=".length);
    for (const [payload, signature] of [
      [body.replace("auto_close", "close"), sign(body)],
      [body, sign(body, "another-secret")],
      [body, bare],
      [body, null],
    ] as [string, string | null][]) {
      expect(await verifyWebhook({ payload, signature }, ctx())).toEqual({ valid: false });
    }
  });

  test("no webhookSecret: a configuration error", async () => {
    const e: any = await verifyWebhook({ payload: body, signature: sign(body) }, ctx({}, { accessToken: FAKE_TOKEN })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
  });
});

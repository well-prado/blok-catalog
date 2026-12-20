// docusign nodes against the fake eSignature REST API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { ACCOUNT_ID, FAKE_TOKEN, startFakeDocusign } from "../fake/server";
import { limits } from "../nodes/v1/docusign/lib/client";
import sendContract from "../nodes/v1/docusign/send/send.contract.json";
import send from "../nodes/v1/docusign/send/send";
import statusContract from "../nodes/v1/docusign/status/status.contract.json";
import status from "../nodes/v1/docusign/status/status";

const fake = startFakeDocusign();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.envelopes.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ accessToken: FAKE_TOKEN, accountId: ACCOUNT_ID, apiBase: fake.url, ...over });
const ctx = (over: Record<string, unknown> = {}, docusign: Record<string, unknown> = conn()) => ({
  runId: "run_1",
  stepKey: "run_1:sign",
  attempt: 1,
  stepStarts: 1,
  connections: { docusign },
  ...over,
});
const ENVELOPES = `/restapi/v2.1/accounts/${ACCOUNT_ID}/envelopes`;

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

async function slowServer(run: (url: string) => Promise<void>) {
  const slow = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
  const was = limits.timeoutMs;
  limits.timeoutMs = 100;
  try {
    await run(`http://127.0.0.1:${slow.port}`);
  } finally {
    limits.timeoutMs = was;
    slow.stop(true);
  }
}

const PDF = Buffer.from("%PDF-1.4 fake").toString("base64");
const input = {
  document: { filename: "Contrato.PDF", contentBase64: PDF },
  signers: [
    { name: "Ana", email: "ana@example.com" },
    { name: "Bia", email: "bia@example.com" },
  ],
  name: "Contrato 42",
  message: "Por favor, assine.",
  expireAfterDays: 15,
};

describe("send", () => {
  test("sends the envelope in one call, with the step key in a hidden custom field", async () => {
    const out = await send(input, ctx());
    expect(out).toEqual({ envelopeId: expect.stringMatching(/^e0000000-/), status: "sent", providerStatus: "sent" });
    fitsContract(out, sendContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: ENVELOPES });
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(r.body).toEqual({
      emailSubject: "Contrato 42",
      emailBlurb: "Por favor, assine.",
      documents: [{ documentId: "1", name: "Contrato.PDF", fileExtension: "pdf", documentBase64: PDF }],
      recipients: {
        signers: [
          { recipientId: "1", routingOrder: "1", name: "Ana", email: "ana@example.com" },
          { recipientId: "2", routingOrder: "1", name: "Bia", email: "bia@example.com" },
        ],
      },
      customFields: { textCustomFields: [{ name: "blokStepKey", value: "run_1:sign", show: "false", required: "false" }] },
      notification: { useAccountDefaults: "false", expirations: { expireEnabled: "true", expireAfter: "15", expireWarn: "0" } },
      status: "sent",
    });
  });

  test("a step that started before and had sent its envelope answers it, sending nothing", async () => {
    const first = await send(input, ctx());
    fake.reset();
    const again = await send(input, ctx({ stepStarts: 2, attempt: 2 }));
    expect(again).toEqual(first);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "GET", path: ENVELOPES });
    expect(r.query.get("custom_field")).toBe("blokStepKey=run_1:sign");
    expect(Date.now() - Date.parse(r.query.get("from_date")!)).toBeGreaterThan(29 * 24 * 3600 * 1000);
    expect(fake.envelopes.size).toBe(1);
  });

  test("a step that started before and sent nothing sends now; another step's envelope does not count", async () => {
    await send(input, ctx({ stepKey: "run_0:sign" }));
    const out = await send(input, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("sent");
    expect(fake.envelopes.size).toBe(2);
  });

  test("no name: the subject says what to sign; outside a run: no custom field", async () => {
    const { name, ...rest } = input;
    await send(rest, ctx({ stepKey: null, stepStarts: null }));
    expect(fake.requests[0]!.body.emailSubject).toBe("Please sign: Contrato.PDF");
    expect(fake.requests[0]!.body.customFields).toBeUndefined();
  });

  test("no token or no accountId: a configuration error, nothing sent", async () => {
    for (const c of [{ accountId: ACCOUNT_ID, apiBase: fake.url }, { accessToken: FAKE_TOKEN, apiBase: fake.url }]) {
      const e: any = await send(input, ctx({}, c)).catch((e) => e);
      expect(e).toBeInstanceOf(Error);
      expect(e.code).toBeUndefined();
    }
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("no signers, a filename without extension: invalid_input before calling", async () => {
      expect((await failure(send({ ...input, signers: [] }, ctx()), sendContract)).code).toBe("invalid_input");
      expect((await failure(send({ ...input, document: { filename: "contrato", contentBase64: PDF } }, ctx()), sendContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("DocuSign's 400: invalid_input with its errorCode", async () => {
      const e = await failure(send({ ...input, signers: [{ name: "X", email: "nope" }] }, ctx()), sendContract);
      expect(e).toMatchObject({ code: "invalid_input", message: expect.stringContaining("(INVALID_EMAIL_ADDRESS_FOR_RECIPIENT)") });
    });

    test("a wrong token: unauthorized, and the message does not carry it", async () => {
      expect((await failure(send(input, ctx({}, conn({ accessToken: "wrong.token.1" }))), sendContract, "wrong.token.1")).code).toBe("unauthorized");
    });

    test("another account: forbidden (USER_DOES_NOT_BELONG_TO_SPECIFIED_ACCOUNT)", async () => {
      expect((await failure(send(input, ctx({}, conn({ accountId: "other" }))), sendContract)).code).toBe("forbidden");
    });

    test("404: not_found; 429 and HOURLY_APIINVOCATION_LIMIT_EXCEEDED: rate_limited", async () => {
      fake.script(
        { method: "POST", path: ENVELOPES, status: 404, body: { errorCode: "RESOURCE_NOT_FOUND", message: "Not found" } },
        { method: "POST", path: ENVELOPES, status: 429, body: { errorCode: "TOO_MANY_REQUESTS", message: "Slow down" } },
        { method: "POST", path: ENVELOPES, status: 400, body: { errorCode: "HOURLY_APIINVOCATION_LIMIT_EXCEEDED", message: "The maximum number of hourly API invocations has been exceeded." } },
      );
      expect((await failure(send(input, ctx()), sendContract)).code).toBe("not_found");
      expect((await failure(send(input, ctx()), sendContract)).code).toBe("rate_limited");
      expect((await failure(send(input, ctx()), sendContract)).code).toBe("rate_limited");
    });

    test("a 5xx or a dropped connection: upstream_unavailable, the envelope may have been sent", async () => {
      fake.script({ method: "POST", path: ENVELOPES, status: 503 }, { method: "POST", path: ENVELOPES, drop: true });
      for (let i = 0; i < 2; i++) {
        const e = await failure(send(input, ctx()), sendContract);
        expect(e.code).toBe("upstream_unavailable");
        expect(e.message).toContain("may have been sent");
      }
    });

    test("nothing listening: upstream_unavailable; no answer in time: timeout", async () => {
      expect((await failure(send(input, ctx({}, conn({ apiBase: "http://127.0.0.1:1" }))), sendContract)).code).toBe("upstream_unavailable");
      await slowServer(async (url) => {
        expect((await failure(send(input, ctx({}, conn({ apiBase: url }))), sendContract)).code).toBe("timeout");
      });
    });
  });
});

describe("status", () => {
  test("maps DocuSign's statuses to the common set and keeps DocuSign's", async () => {
    const { envelopeId } = await send(input, ctx());
    const e = fake.envelopes.get(envelopeId)!;
    const cases: [Record<string, unknown>, string, string][] = [
      [{}, "sent", "sent"],
      [{ status: "delivered" }, "sent", "delivered"],
      [{ status: "created" }, "draft", "created"],
      [{ status: "completed", completedDateTime: "2026-12-21T10:00:00.0000000Z" }, "signed", "completed"],
      [{ status: "declined" }, "declined", "declined"],
      [{ status: "voided", voidedReason: "Cancelled by sender" }, "canceled", "voided"],
      [{ status: "voided", voidedReason: "Envelope has expired." }, "expired", "voided"],
    ];
    for (const [change, common, providerStatus] of cases) {
      Object.assign(e, change);
      const out = await status({ envelopeId }, ctx());
      expect(out).toMatchObject({ envelopeId, status: common, providerStatus, statusChangedAt: "2026-12-20T13:00:00.0000000Z" });
      fitsContract(out, statusContract);
    }
    expect(fake.requests.at(-1)!.path).toBe(`${ENVELOPES}/${envelopeId}`);
  });

  test("an unknown envelope (400 ENVELOPE_DOES_NOT_EXIST): not_found; a wrong token: unauthorized; another account: forbidden", async () => {
    expect((await failure(status({ envelopeId: "nope" }, ctx()), statusContract)).code).toBe("not_found");
    expect((await failure(status({ envelopeId: "nope" }, ctx({}, conn({ accessToken: "bad.token.2" }))), statusContract, "bad.token.2")).code).toBe("unauthorized");
    expect((await failure(status({ envelopeId: "nope" }, ctx({}, conn({ accountId: "other" }))), statusContract)).code).toBe("forbidden");
  });

  test("400, 429 and 5xx", async () => {
    for (const [s, code] of [[400, "invalid_input"], [429, "rate_limited"], [500, "upstream_unavailable"]] as const) {
      fake.script({ path: `${ENVELOPES}/*`, status: s, body: { errorCode: "X", message: "no" } });
      expect((await failure(status({ envelopeId: "x" }, ctx()), statusContract)).code).toBe(code);
    }
  });

  test("nothing listening: upstream_unavailable; no answer in time: timeout", async () => {
    expect((await failure(status({ envelopeId: "x" }, ctx({}, conn({ apiBase: "http://127.0.0.1:1" }))), statusContract)).code).toBe("upstream_unavailable");
    await slowServer(async (url) => {
      expect((await failure(status({ envelopeId: "x" }, ctx({}, conn({ apiBase: url }))), statusContract)).code).toBe("timeout");
    });
  });
});

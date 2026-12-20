// The nfeio nodes against the fake NFE.io API v1: one test per behaviour their contracts promise.
import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { FAKE_COMPANY, FAKE_KEY, startFakeNfeio } from "../fake/server";
import cancelContract from "../nodes/v1/nfeio/cancel/cancel.contract.json";
import cancel from "../nodes/v1/nfeio/cancel/cancel";
import getContract from "../nodes/v1/nfeio/get/get.contract.json";
import get from "../nodes/v1/nfeio/get/get";
import issueContract from "../nodes/v1/nfeio/issue-nfse/issue-nfse.contract.json";
import issue from "../nodes/v1/nfeio/issue-nfse/issue-nfse";
import { externalIdFor } from "../nodes/v1/nfeio/lib/client";
import webhookContract from "../nodes/v1/nfeio/verify-webhook/verify-webhook.contract.json";
import verify from "../nodes/v1/nfeio/verify-webhook/verify-webhook";

const fake = startFakeNfeio();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const SECRET = "fake-nfeio-webhook-secret-0123456789abcd";
const conn = (over: Record<string, unknown> = {}) => ({ nfeio: { apiKey: FAKE_KEY, companyId: FAKE_COMPANY, webhookSecret: SECRET, apiBase: `${fake.url}/v1`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:nfse", attempt: 1, stepStarts: 1, connections: conn(), ...over });
const replay = (over: Record<string, unknown> = {}) => ctx({ attempt: 2, stepStarts: 2, ...over });
const INVOICES = `/v1/companies/${FAKE_COMPANY}/serviceinvoices`;
const EXT = externalIdFor(undefined, "run_1:nfse")!;

const customer = { name: "Ana Souza", document: "12345678909", email: "ana@example.com" };
const address = { street: "Rua das Flores", number: "100", complement: "ap 3", district: "Centro", cityCode: "3550308", city: "São Paulo", state: "SP", postalCode: "01001000" };
const nfse = (over: Record<string, unknown> = {}) => ({
  amountCents: 4990,
  service: { description: "Assinatura mensal do plano Pro", serviceCode: "0107" },
  customer,
  ...over,
});

async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const secret of [FAKE_KEY, SECRET]) expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}
function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

test("every contract implements its fiscal interface and keeps every object closed", () => {
  expect(issueContract.implements).toBe("fiscal/issue@1");
  expect(getContract.implements).toBe("fiscal/get@1");
  expect(cancelContract.implements).toBe("fiscal/cancel@1");
  const closed = (s: any): boolean =>
    !s || typeof s !== "object" ? true : s.type === "object" ? s.additionalProperties === false && Object.values(s.properties ?? {}).every(closed) : s.type === "array" ? closed(s.items) : true;
  for (const c of [issueContract, getContract, cancelContract]) expect(closed(c.input) && closed(c.output)).toBe(true);
  // verify-webhook's input.headers is the request's header map (payment/verify-webhook@1's shape), open by nature;
  // everything else in it is closed.
  const { headers, ...rest } = webhookContract.input.properties as Record<string, any>;
  expect(headers).toEqual({ type: "object", description: expect.any(String) });
  expect(closed({ ...webhookContract.input, properties: rest }) && closed(webhookContract.output)).toBe(true);
  expect(issueContract.retryable).not.toContain("timeout"); // no idempotency key at NFE.io
});

describe("nfeio/issue-nfse@1", () => {
  test("sends one POST with the key in Authorization, the step's externalId, the amount as an exact decimal; answers processing", async () => {
    const out = await issue(nfse(), ctx());
    expect(out).toEqual({
      id: "inv_00000001", kind: "nfse", status: "processing", providerStatus: "WaitingCalculateTaxes", number: null, verificationCode: null,
      accessKey: null, pdfUrl: null, xmlUrl: null, messages: [], externalId: EXT,
    });
    fitsContract(out, issueContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: INVOICES });
    expect(r.headers.get("authorization")).toBe(FAKE_KEY);
    expect(r.body).toEqual({
      cityServiceCode: "0107",
      description: "Assinatura mensal do plano Pro",
      servicesAmount: 49.9,
      externalId: EXT,
      borrower: { type: "NaturalPerson", name: "Ana Souza", federalTaxNumber: 12345678909, email: "ana@example.com" },
    });
  });

  test("a company with an address, a municipal tax code, an ISS rate and its own externalId", async () => {
    await issue(
      nfse({ externalId: "pedido-42", issuedAt: "2026-12-20T10:00:00-03:00", customer: { name: "Loja X Ltda", document: "98765432000110", address }, service: { description: "Consultoria", serviceCode: "1701", municipalTaxCode: "170101", issRate: 2.5 } }),
      ctx(),
    );
    expect(fake.requests[0]!.body).toEqual({
      cityServiceCode: "170101",
      federalServiceCode: "1701",
      description: "Consultoria",
      servicesAmount: 49.9,
      issRate: 0.025,
      externalId: "pedido-42",
      issuedOn: "2026-12-20T10:00:00-03:00",
      borrower: {
        type: "LegalEntity", name: "Loja X Ltda", federalTaxNumber: 98765432000110,
        address: { country: "BRA", postalCode: "01001000", street: "Rua das Flores", number: "100", additionalInformation: "ap 3", district: "Centro", city: { code: "3550308", name: "São Paulo" }, state: "SP" },
      },
    });
  });

  test("centavos convert exactly, with no float drift", async () => {
    for (const [cents, reais] of [[1005, 10.05], [1, 0.01], [100000001, 1000000.01]] as const) {
      fake.reset();
      await issue(nfse({ amountCents: cents }), ctx({ stepKey: `run_${cents}:nfse` }));
      expect(fake.requests[0]!.body.servicesAmount).toBe(reais);
    }
  });

  test("a 202 with only a Location header answers the id from it", async () => {
    fake.locationOnly();
    expect(await issue(nfse(), ctx())).toMatchObject({ id: "inv_00000001", status: "processing", externalId: EXT });
  });

  test("a replayed step whose first answer was lost finds the invoice by externalId and sends nothing", async () => {
    fake.loseNextAnswer();
    expect((await failure(issue(nfse(), ctx()), issueContract)).code).toBe("upstream_unavailable");
    const out = await issue(nfse(), replay());
    expect(out).toMatchObject({ id: "inv_00000001", status: "processing" });
    expect(fake.requestsTo(INVOICES, "POST")).toHaveLength(1);
    expect(fake.requests.at(-1)).toMatchObject({ method: "GET", path: `${INVOICES}/external/${EXT}` });
  });

  test("a replayed step that finds nothing sends nothing and answers maybe_sent with an id get resolves", async () => {
    const out = await issue(nfse(), replay());
    expect(out).toMatchObject({ id: `external:${EXT}`, status: "maybe_sent", externalId: EXT });
    fitsContract(out, issueContract);
    expect(fake.requestsTo(INVOICES, "POST")).toHaveLength(0);
    // Polling get with that id sees the invoice once it is there (here: issued by a later, explicit call).
    expect((await failure(get({ id: out.id }, ctx()), getContract)).code).toBe("not_found");
    await issue(nfse(), ctx());
    expect(await get({ id: out.id }, ctx())).toMatchObject({ id: "inv_00000001", status: "processing" });
  });

  test("an externalId NFE.io already has (400 já existe) answers that invoice", async () => {
    await issue(nfse(), ctx());
    fake.issue("inv_00000001");
    expect(await issue(nfse(), ctx())).toMatchObject({ id: "inv_00000001", status: "authorized" });
  });

  test("a 400 validation error is invalid_input with NFE.io's message", async () => {
    const e = await failure(issue(nfse({ service: { description: "x", serviceCode: "" } }), ctx()), issueContract);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("cityServiceCode");
  });

  test("outside a run with no externalId it sends without one", async () => {
    const out = await issue(nfse(), ctx({ stepKey: null, stepStarts: null }));
    expect(out).toMatchObject({ status: "processing", externalId: null });
    expect(fake.requests[0]!.body.externalId).toBeUndefined();
  });
});

describe("nfeio/get@1", () => {
  test("queued, then issued: number, check code and the PDF/XML addresses NFE.io redirects to", async () => {
    const { id } = await issue(nfse(), ctx());
    expect(await get({ id }, ctx())).toMatchObject({ status: "processing", pdfUrl: null });
    fake.issue(id);
    const out = await get({ id }, ctx());
    expect(out).toEqual({
      id, kind: "nfse", status: "authorized", providerStatus: "Issued", number: "1001", verificationCode: "CK0001", accessKey: null,
      pdfUrl: `https://files.nfe.fake.test/${id}.pdf`, xmlUrl: `https://files.nfe.fake.test/${id}.xml`, messages: [], externalId: EXT,
    });
    fitsContract(out, getContract);
    expect(fake.requests.filter((r) => r.method === "GET").map((r) => r.path)).toContain(`${INVOICES}/${id}/pdf`);
  });

  test("a failed issue answers rejected with NFE.io's flowMessage", async () => {
    const { id } = await issue(nfse(), ctx());
    fake.failIssue(id);
    expect(await get({ id }, ctx())).toMatchObject({ status: "rejected", providerStatus: "IssueFailed", messages: ["Código de serviço inválido para o município"] });
  });

  test("a PDF lookup that fails leaves pdfUrl null, the read still answers", async () => {
    const { id } = await issue(nfse(), ctx());
    fake.issue(id);
    fake.script({ path: `${INVOICES}/*/pdf`, status: 500, body: { message: "boom" } });
    expect(await get({ id }, ctx())).toMatchObject({ status: "authorized", pdfUrl: null, xmlUrl: `https://files.nfe.fake.test/${id}.xml` });
  });

  test("an unknown id is not_found", async () => {
    expect((await failure(get({ id: "inv_nope" }, ctx()), getContract)).code).toBe("not_found");
  });
});

describe("nfeio/cancel@1", () => {
  async function issued() {
    const { id } = await issue(nfse(), ctx());
    fake.issue(id);
    fake.requests.length = 0;
    return id;
  }

  test("an issued invoice: one DELETE, answered cancelling (NFE.io queues it), then cancelled", async () => {
    const id = await issued();
    const out = await cancel({ id, reason: "Pedido cancelado pelo cliente" }, ctx());
    expect(out).toEqual({ id, status: "cancelling", providerStatus: "WaitingSendCancel", xmlUrl: null, messages: [] });
    fitsContract(out, cancelContract);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ method: "DELETE", path: `${INVOICES}/${id}` });
    expect(fake.requests[0]!.headers.get("authorization")).toBe(FAKE_KEY);
    fake.finishCancel(id);
    expect(await get({ id }, ctx())).toMatchObject({ status: "cancelled" });
  });

  test("cancelling again answers the state; a replayed step reads first and sends no DELETE", async () => {
    const id = await issued();
    await cancel({ id }, ctx());
    expect(await cancel({ id }, ctx())).toMatchObject({ status: "cancelling" });
    fake.finishCancel(id);
    expect(await cancel({ id }, replay())).toMatchObject({ status: "cancelled" });
    expect(fake.requestsTo(`${INVOICES}/*`, "DELETE")).toHaveLength(2);
  });

  test("an id external:<externalId> is resolved first", async () => {
    await issued();
    expect(await cancel({ id: `external:${EXT}` }, ctx())).toMatchObject({ id: "inv_00000001", status: "cancelling" });
  });

  test("an invoice not issued yet is conflict", async () => {
    const { id } = await issue(nfse(), ctx());
    expect((await failure(cancel({ id }, ctx()), cancelContract)).code).toBe("conflict");
  });

  test("an unknown id is not_found", async () => {
    expect((await failure(cancel({ id: "inv_nope" }, ctx()), cancelContract)).code).toBe("not_found");
  });
});

describe("nfeio/verify-webhook@1", () => {
  const body = '{"id":"inv_00000001","flowStatus":"Issued","externalId":"pedido-42"}';
  const sign = (payload: string, secret = SECRET) => `sha1=${createHmac("sha1", secret).update(payload, "utf8").digest("hex").toUpperCase()}`;

  test("a signature made with the secret over the raw body verifies (upper or lower case hex)", async () => {
    expect(await verify({ rawBody: body, headers: { "X-Hub-Signature": sign(body) } }, ctx())).toEqual({ valid: true });
    expect(await verify({ rawBody: body, headers: { "x-hub-signature": sign(body).toLowerCase(), "x-hook-id": "hk_1" } }, ctx())).toEqual({ valid: true });
    expect(fake.requests).toHaveLength(0);
  });

  test("a changed body, another secret, no prefix, a missing header: invalid_signature", async () => {
    for (const signature of [sign(body + " "), sign(body, "another-secret-another-secret-0000"), sign(body).slice(5), null, "", "sha1=zz"]) {
      const e = await failure(verify({ rawBody: body, headers: signature === null ? {} : { "x-hub-signature": signature } }, ctx()), webhookContract);
      expect(e.code).toBe("invalid_signature");
    }
  });

  test("no webhookSecret in the connection: unauthorized", async () => {
    expect((await failure(verify({ rawBody: body, headers: { "x-hub-signature": sign(body) } }, ctx({ connections: conn({ webhookSecret: undefined }) })), webhookContract)).code).toBe("unauthorized");
  });
});

describe("connection and failures, every API node", () => {
  const nodes: [string, any, (c: any) => Promise<unknown>][] = [
    ["issue-nfse", issueContract, (c) => issue(nfse(), c)],
    ["get", getContract, (c) => get({ id: "inv_00000001" }, c)],
    ["cancel", cancelContract, (c) => cancel({ id: "inv_00000001" }, c)],
  ];
  for (const [name, contract, run] of nodes) {
    test(`${name}: no apiKey or no companyId is unauthorized, nothing sent`, async () => {
      for (const over of [{ apiKey: undefined }, { companyId: undefined }]) {
        expect((await failure(run(ctx({ connections: conn(over) })), contract)).code).toBe("unauthorized");
      }
      expect(fake.requests).toHaveLength(0);
    });
    test(`${name}: a wrong key (401) is unauthorized and the message never carries it`, async () => {
      const e = await failure(run(ctx({ connections: conn({ apiKey: "wrong-key-value" }) })), contract);
      expect(e.code).toBe("unauthorized");
      expect(e.message).not.toContain("wrong-key-value");
    });
    test(`${name}: 403 forbidden, 429 rate_limited, 5xx and a drop upstream_unavailable`, async () => {
      for (const [status, code] of [[403, "forbidden"], [429, "rate_limited"], [500, "upstream_unavailable"], [502, "upstream_unavailable"]] as const) {
        fake.reset();
        fake.script({ path: INVOICES, status, body: { message: `HTTP ${status}` } }, { path: `${INVOICES}/*`, status, body: { message: `HTTP ${status}` } });
        expect((await failure(run(ctx()), contract)).code).toBe(code);
        if (code !== "forbidden") expect(contract.retryable).toContain(code);
      }
      fake.reset();
      fake.script({ path: INVOICES, drop: true, times: 2 }, { path: `${INVOICES}/*`, drop: true, times: 2 });
      expect((await failure(run(ctx()), contract)).code).toBe("upstream_unavailable");
    });
    test(`${name}: nothing listening is upstream_unavailable`, async () => {
      expect((await failure(run(ctx({ connections: conn({ apiBase: "http://127.0.0.1:1" }) })), contract)).code).toBe("upstream_unavailable");
    });
  }

  describe("timeout", () => {
    const original = AbortSignal.timeout;
    let hang: ReturnType<typeof Bun.serve>;
    beforeEach(() => {
      AbortSignal.timeout = () => original.call(AbortSignal, 50);
      hang = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Promise<Response>(() => {}) });
    });
    afterEach(() => {
      AbortSignal.timeout = original;
      hang.stop(true);
    });
    for (const [name, contract, run] of nodes)
      test(`${name}: no answer in time is timeout${name === "issue-nfse" ? ", not retryable (it may have been issued)" : ", retryable"}`, async () => {
        const e = await failure(run(ctx({ connections: conn({ apiBase: `http://127.0.0.1:${hang.port}/v1` }) })), contract);
        expect(e.code).toBe("timeout");
        expect(contract.retryable.includes("timeout")).toBe(name !== "issue-nfse");
      });
  });
});

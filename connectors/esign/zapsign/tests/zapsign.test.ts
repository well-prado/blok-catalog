// zapsign nodes against the fake ZapSign API v1: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeZapsign } from "../fake/server";
import { limits } from "../nodes/v1/zapsign/lib/client";
import sendContract from "../nodes/v1/zapsign/send/send.contract.json";
import send from "../nodes/v1/zapsign/send/send";
import statusContract from "../nodes/v1/zapsign/status/status.contract.json";
import status from "../nodes/v1/zapsign/status/status";

const fake = startFakeZapsign();
afterAll(() => fake.stop());
beforeEach(() => {
  fake.reset();
  fake.docs.clear();
});

const conn = (over: Record<string, unknown> = {}) => ({ apiToken: FAKE_TOKEN, apiBase: fake.url, ...over });
const ctx = (over: Record<string, unknown> = {}, zapsign: Record<string, unknown> = conn()) => ({
  runId: "run_1",
  stepKey: "run_1:sign",
  attempt: 1,
  stepStarts: 1,
  connections: { zapsign },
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
  document: { filename: "contrato.pdf", contentBase64: PDF },
  signers: [
    { name: "Ana", email: "ana@example.com", phone: "+55 11 99999-8888" },
    { name: "Bob", email: "bob@example.com", phone: "+1 4155550100" },
  ],
  name: "Contrato 42",
  message: "Por favor, assine.",
  deadline: "2027-01-31T23:59:59-03:00",
};

describe("send", () => {
  test("creates the document with its signers in one call and answers the token and the first sign_url", async () => {
    const out = await send(input, ctx());
    const doc = [...fake.docs.values()][0];
    expect(out).toEqual({
      envelopeId: doc.token,
      status: "sent",
      providerStatus: "pending",
      signUrl: doc.signers[0].sign_url,
      signers: [
        { name: "Ana", email: "ana@example.com", status: "new", signUrl: doc.signers[0].sign_url },
        { name: "Bob", email: "bob@example.com", status: "new", signUrl: doc.signers[1].sign_url },
      ],
    });
    fitsContract(out, sendContract);
    expect(fake.requests).toHaveLength(1);
    const r = fake.requests[0]!;
    expect(r).toMatchObject({ method: "POST", path: "/api/v1/docs/" });
    expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
    expect(r.body).toEqual({
      name: "Contrato 42",
      base64_pdf: PDF,
      lang: "pt-br",
      signers: [
        { name: "Ana", email: "ana@example.com", send_automatic_email: true, phone_country: "55", phone_number: "11999998888" },
        { name: "Bob", email: "bob@example.com", send_automatic_email: true, phone_country: "1", phone_number: "4155550100" },
      ],
      custom_message: "Por favor, assine.",
      date_limit_to_sign: "2027-01-31T23:59:59-03:00",
      external_id: "run_1:sign",
    });
  });

  test("an E.164 Brazilian phone without spaces", async () => {
    await send({ ...input, signers: [{ name: "Ana", email: "ana@example.com", phone: "+5511999998888" }] }, ctx());
    expect(fake.requests[0]!.body.signers[0]).toMatchObject({ phone_country: "55", phone_number: "11999998888" });
  });

  test("a step that started before sends nothing and answers maybe_sent", async () => {
    const out = await send(input, ctx({ stepStarts: 2, attempt: 2 }));
    expect(out).toEqual({ status: "maybe_sent" });
    fitsContract(out, sendContract);
    expect(fake.requests).toHaveLength(0);
  });

  test("outside a run it sends, with no external_id", async () => {
    await send(input, ctx({ stepKey: null, stepStarts: null }));
    expect(fake.requests[0]!.body.external_id).toBeUndefined();
  });

  test("no apiToken: a configuration error, nothing sent", async () => {
    const e: any = await send(input, ctx({}, { apiBase: fake.url })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });

  describe("errors", () => {
    test("no signers, a file that is not a PDF, a phone without country: invalid_input before calling", async () => {
      expect((await failure(send({ ...input, signers: [] }, ctx()), sendContract)).code).toBe("invalid_input");
      expect((await failure(send({ ...input, document: { filename: "a.docx", contentBase64: PDF } }, ctx()), sendContract)).code).toBe("invalid_input");
      expect((await failure(send({ ...input, signers: [{ name: "A", email: "a@x.com", phone: "11999998888" }] }, ctx()), sendContract)).code).toBe("invalid_input");
      expect(fake.requests).toHaveLength(0);
    });

    test("ZapSign's 400: invalid_input in its words", async () => {
      const e = await failure(send({ ...input, document: { filename: "x.pdf", contentBase64: "bm90IGEgcGRm" } }, ctx()), sendContract);
      expect(e).toMatchObject({ code: "invalid_input", message: "Não foi possível ler o PDF enviado." });
    });

    test("a field's list of problems is read too", async () => {
      fake.script({ path: "/api/v1/docs/", status: 400, body: { signers: ["Este campo é obrigatório."] } });
      expect((await failure(send(input, ctx()), sendContract)).message).toBe("signers: Este campo é obrigatório.");
    });

    test("a wrong token: unauthorized, and the message does not carry it", async () => {
      expect((await failure(send(input, ctx({}, conn({ apiToken: "wrong-token-1" }))), sendContract, "wrong-token-1")).code).toBe("unauthorized");
    });

    test("402, 403, 404, 429 and 5xx", async () => {
      for (const [s, code] of [[402, "quota_exceeded"], [403, "forbidden"], [404, "not_found"], [429, "rate_limited"], [500, "upstream_unavailable"]] as const) {
        fake.script({ path: "/api/v1/docs/", status: s, body: { detail: "no" } });
        expect((await failure(send(input, ctx()), sendContract)).code).toBe(code);
      }
    });

    test("a dropped connection: upstream_unavailable, it may have been sent", async () => {
      fake.script({ path: "/api/v1/docs/", drop: true });
      const e = await failure(send(input, ctx()), sendContract);
      expect(e.code).toBe("upstream_unavailable");
      expect(e.message).toContain("may have been created");
    });

    test("nothing listening: upstream_unavailable", async () => {
      expect((await failure(send(input, ctx({}, conn({ apiBase: "http://127.0.0.1:1" }))), sendContract)).code).toBe("upstream_unavailable");
    });

    test("no answer in time: timeout", async () => {
      await slowServer(async (url) => {
        expect((await failure(send(input, ctx({}, conn({ apiBase: url }))), sendContract)).code).toBe("timeout");
      });
    });
  });
});

describe("status", () => {
  test("maps ZapSign's statuses to the common set and keeps ZapSign's", async () => {
    const { envelopeId } = await send({ ...input, deadline: undefined }, ctx());
    const doc = fake.docs.get(envelopeId!)!;
    const cases: [Partial<typeof doc>, string, string][] = [
      [{}, "sent", "pending"],
      [{ status: "signed", signed_file: "https://zapsign.s3.amazonaws.com/fake/signed.pdf" }, "signed", "signed"],
      [{ status: "refused", signed_file: null }, "declined", "refused"],
      [{ status: "pending", date_limit_to_sign: "2026-01-01T00:00:00Z" }, "expired", "pending"],
      [{ status: "pending", date_limit_to_sign: null, deleted: true }, "canceled", "pending"],
    ];
    for (const [change, common, providerStatus] of cases) {
      Object.assign(doc, change);
      const out = await status({ envelopeId: envelopeId! }, ctx());
      expect(out).toMatchObject({ envelopeId, status: common, providerStatus });
      expect(out.signers).toHaveLength(2);
      fitsContract(out, statusContract);
    }
    Object.assign(doc, { status: "signed", deleted: false, signed_file: "https://zapsign.s3.amazonaws.com/fake/signed.pdf" });
    expect((await status({ envelopeId: envelopeId! }, ctx())).signedFileUrl).toBe("https://zapsign.s3.amazonaws.com/fake/signed.pdf");
    expect(fake.requests.at(-1)!.path).toBe(`/api/v1/docs/${envelopeId}/`);
  });

  test("an unknown document: not_found; a wrong token: unauthorized", async () => {
    expect((await failure(status({ envelopeId: "nope" }, ctx()), statusContract)).code).toBe("not_found");
    expect((await failure(status({ envelopeId: "nope" }, ctx({}, conn({ apiToken: "bad-token-9" }))), statusContract, "bad-token-9")).code).toBe("unauthorized");
  });

  test("400, 403, 429 and 5xx", async () => {
    for (const [s, code] of [[400, "invalid_input"], [403, "forbidden"], [429, "rate_limited"], [503, "upstream_unavailable"]] as const) {
      fake.script({ path: "/api/v1/docs/*/", status: s, body: { detail: "no" } });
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

// The recipe ejected into a real app with the focusnfe and resend connectors, run under blokctl dev --workers
// against their fakes. Checks run every second here (every 30 s as shipped).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { FAKE_TOKEN, startFakeFocusNfe } from "../../../connectors/fiscal/focusnfe/fake/server";
import { FAKE_API_KEY, startFakeResend } from "../../../connectors/communication/resend/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const SECRET = `whsec_${Buffer.from("invoice-events-secret-0123456789").toString("base64")}`;

// Standard Webhooks: webhook-signature is v1,<base64 HMAC-SHA256 of id.timestamp.body under the decoded secret>.
function signed(body: string, secret = SECRET) {
  const id = `msg_${crypto.randomUUID()}`;
  const ts = String(Math.floor(Date.now() / 1000));
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const sig = createHmac("sha256", key).update(`${id}.${ts}.${body}`).digest("base64");
  return { "content-type": "application/json", "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` };
}

describe.skipIf(!hasBlokctl)("invoice-on-paid", () => {
  const focus = startFakeFocusNfe();
  const resend = startFakeResend();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("invoice-on-paid", {
      connections: {
        focusnfe: { provider: "focusnfe", fields: { token: FAKE_TOKEN, apiBase: focus.url, cnpj: "12345678000199", inscricaoMunicipal: "123456", codigoMunicipio: "3550308" } },
        resend: { provider: "resend", fields: { apiKey: FAKE_API_KEY, apiBase: resend.url } },
      },
      env: { INVOICE_EVENTS_SECRET: SECRET, BLOK_PUBLIC_NFSE_SERVICE_CODE: "0107", BLOK_PUBLIC_INVOICE_FROM: "Notas <notas@example.com>" },
      workers: true,
      edit: (dir) => {
        for (const wf of ["issue/issue.json", "check/check.json"]) {
          const file = join(dir, "workflows/v1/invoices", wf);
          writeFileSync(file, readFileSync(file, "utf8").replaceAll('"delay": "30s"', '"delay": "1s"'));
        }
      },
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    focus.stop();
    resend.stop();
  });

  const paid = (paymentId: string, over: Record<string, unknown> = {}, secret = SECRET) => {
    const body = JSON.stringify({
      paymentId,
      amountCents: 4990,
      description: "Consultoria de dezembro",
      customer: { name: "Ana Souza", document: "529.982.247-25", email: "ana@example.com" },
      ...over,
    });
    return fetch(`${app.url}/invoices/payments`, { method: "POST", headers: signed(body, secret), body });
  };
  const invoice = async (id: string) => {
    const res = await fetch(`${app.url}/invoices/${id}`, { headers: { authorization: "Bearer dev:backoffice" } });
    return { status: res.status, body: await res.json() };
  };
  const statusOf = (id: string, want: string) =>
    eventually(async () => {
      const { body } = await invoice(id);
      return body.status === want && body;
    }, 20_000);
  const mailsTo = (subject: string) => resend.sent.filter((m) => m.subject === subject);

  test("a confirmed payment issues its NFS-e, polls until it is authorized, keeps it and e-mails the PDF link once", async () => {
    const res = await paid("pay_000000000001");
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ received: true, invoiceId: "pay_000000000001", queued: 1 });

    await statusOf("pay_000000000001", "processing");
    const sent = focus.requestsTo("/v2/nfse", "POST").at(-1)!;
    expect(sent.query.get("ref")).toBe("pay_000000000001");
    expect(sent.body).toMatchObject({ tomador: { razao_social: "Ana Souza", cpf: "52998224725" }, servico: { discriminacao: "Consultoria de dezembro", item_lista_servico: "0107" } });
    expect(resend.sent).toHaveLength(0);

    focus.authorize("nfse", "pay_000000000001");
    const done = await statusOf("pay_000000000001", "authorized");
    // a copy: Bun 1.4 toMatchObject writes its asymmetric matchers into the object it is given
    expect({ ...done }).toMatchObject({ number: expect.any(String), verificationCode: expect.any(String), pdfUrl: expect.stringContaining(".pdf"), checks: expect.any(Number) });
    const emailed = await eventually(async () => (await invoice("pay_000000000001")).body.emailedAt);
    expect(emailed).toEqual(expect.any(String));
    const [mail] = mailsTo(`Nota fiscal nº ${done.number}`);
    expect(mail).toMatchObject({ from: "Notas <notas@example.com>", to: ["ana@example.com"] });
    expect(mail.html).toContain(done.pdfUrl);
    await Bun.sleep(2500); // a later check would e-mail again: none does
    expect(mailsTo(`Nota fiscal nº ${done.number}`)).toHaveLength(1);
  }, 40_000);

  test("the same payment confirmed twice issues one note", async () => {
    expect(await (await paid("pay_dup")).json()).toMatchObject({ queued: 1 });
    expect(await (await paid("pay_dup")).json()).toMatchObject({ queued: 0 });
    await statusOf("pay_dup", "processing");
    await Bun.sleep(1500);
    expect(focus.requestsTo("/v2/nfse", "POST").filter((r) => r.query.get("ref") === "pay_dup")).toHaveLength(1);
  }, 30_000);

  test("an event with a wrong signature, or none, is a 401 and queues nothing", async () => {
    expect((await paid("pay_forged", {}, `whsec_${Buffer.from("another-secret").toString("base64")}`)).status).toBe(401);
    const body = JSON.stringify({ paymentId: "pay_forged", amountCents: 1, description: "x", customer: { name: "A", document: "52998224725", email: "a@b.co" } });
    expect((await fetch(`${app.url}/invoices/payments`, { method: "POST", headers: { "content-type": "application/json" }, body })).status).toBe(401);
    expect((await invoice("pay_forged")).status).toBe(404);
  });

  test("an invalid CPF is a 422 and nothing is issued", async () => {
    expect((await paid("pay_badcpf", { customer: { name: "Ana", document: "529.982.247-24", email: "ana@example.com" } })).status).toBe(422);
    expect((await invoice("pay_badcpf")).status).toBe(404);
  });

  test("a note the city hall rejects keeps its messages and sends no e-mail", async () => {
    await paid("pay_rejected");
    await statusOf("pay_rejected", "processing");
    focus.reject("nfse", "pay_rejected");
    const done = await statusOf("pay_rejected", "rejected");
    expect(done.messages).toContain("Inscrição municipal");
    expect(done.emailedAt).toBeNull();
  }, 30_000);

  test("while Focus NFe is down the issue is retried into one note", async () => {
    focus.script({ method: "POST", path: "/v2/nfse", status: 503, times: 2 });
    await paid("pay_outage");
    await statusOf("pay_outage", "processing");
    expect(focus.requestsTo("/v2/nfse", "POST").filter((r) => r.query.get("ref") === "pay_outage").length).toBeGreaterThanOrEqual(3);
    focus.authorize("nfse", "pay_outage");
    await statusOf("pay_outage", "authorized");
  }, 40_000);
});

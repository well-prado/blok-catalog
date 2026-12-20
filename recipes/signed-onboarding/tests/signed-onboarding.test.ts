// The recipe ejected into a real app with the gotenberg and clicksign connectors, run under blokctl dev --workers
// against their fakes: the contract is printed, sent for signature, and Clicksign's webhook activates the account.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, sign, startFakeClicksign, WEBHOOK_SECRET } from "../../../connectors/esign/clicksign/fake/server";
import { startFakeGotenberg } from "../../../connectors/documents/gotenberg/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const CNPJ = "11.222.333/0001-81";

describe.skipIf(!hasBlokctl)("signed-onboarding", () => {
  const clicksign = startFakeClicksign();
  const gotenberg = startFakeGotenberg();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("signed-onboarding", {
      connections: {
        gotenberg: { provider: "gotenberg", fields: { url: gotenberg.url } },
        clicksign: { provider: "clicksign", fields: { accessToken: FAKE_TOKEN, apiBase: clicksign.url } },
      },
      env: { CLICKSIGN_WEBHOOK_SECRET: WEBHOOK_SECRET },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    clicksign.stop();
    gotenberg.stop();
  });

  const call = async (method: string, path: string, user: string, body?: unknown) => {
    const headers = { "content-type": "application/json", authorization: `Bearer dev:${user}` };
    const res = await fetch(`${app.url}${path}`, { method, headers, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  const start = (user: string, over: Record<string, unknown> = {}) =>
    call("POST", "/onboarding", user, {
      company: { name: `Acme ${user}`, document: CNPJ },
      signer: { name: "Ana Souza", email: `ana+${user}@acme.com.br` },
      ...over,
    });
  const webhook = (event: string, envelope: string, secret = WEBHOOK_SECRET) => {
    const body = JSON.stringify({ event: { name: event, occurred_at: "2026-12-20T10:00:00-03:00", data: {} }, envelope: { key: envelope } });
    return fetch(`${app.url}/webhooks/clicksign`, {
      method: "POST",
      headers: { "content-type": "application/json", "content-hmac": sign(body, secret) },
      body,
    });
  };
  const envelopesNamed = (company: string) => [...clicksign.envelopes.values()].filter((e) => e.attributes.name.startsWith(`Contrato ${company}`));

  test("the contract is printed and sent; the signed webhook marks it signed and the account active", async () => {
    const res = await start("acme");
    const envelopeId = res.body.envelopeId;
    expect(res).toMatchObject({ status: 201, body: { status: "sent", accountStatus: "pending", envelopeId: expect.any(String) } });

    const [envelope] = envelopesNamed("Acme acme");
    expect(envelope.id).toBe(envelopeId);
    expect(envelope.attributes.status).toBe("running");
    expect(envelope.attributes.name).toBe(`Contrato Acme acme (${CNPJ})`);
    expect(envelope.documents[0].attributes.filename).toBe("contrato-11222333000181.pdf");
    expect(envelope.signers.map((s: any) => s.attributes.email)).toEqual(["ana+acme@acme.com.br"]);
    const html = String(gotenberg.requestsTo("/forms/chromium/convert/html").at(-1)?.body);
    expect(html).toContain("Acme acme, CNPJ 11.222.333/0001-81");

    expect((await call("GET", "/onboarding", "acme")).body).toMatchObject({
      companyDocument: "11222333000181",
      envelopeId: envelope.id,
      status: "sent",
      accountStatus: "pending",
      signedAt: null,
    });

    const one = await webhook("sign", envelope.id); // one signer of several: changes nothing
    expect(await one.json()).toMatchObject({ received: true, changed: 0 });
    expect((await call("GET", "/onboarding", "acme")).body.status).toBe("sent");

    const closed = await webhook("auto_close", envelope.id);
    expect(closed.status).toBe(200);
    expect(await closed.json()).toMatchObject({ received: true, changed: 1 });
    expect((await call("GET", "/onboarding", "acme")).body).toMatchObject({ status: "signed", accountStatus: "active", signedAt: expect.any(String) });
  }, 20_000);

  test("a second onboarding for the same account is a 409 and sends nothing", async () => {
    expect((await start("dup")).status).toBe(201);
    const again = await start("dup", { company: { name: "Acme dup again", document: CNPJ } });
    expect(again.status).toBe(409);
    expect(envelopesNamed("Acme dup").length).toBe(1);
  }, 20_000);

  test("an invalid CNPJ or e-mail is refused before anything is claimed or sent", async () => {
    const before = clicksign.envelopes.size;
    expect((await start("badcnpj", { company: { name: "Acme", document: "11.222.333/0001-80" } })).status).toBe(422);
    expect((await start("badcnpj", { signer: { name: "Ana", email: "not-an-email" } })).status).toBe(422);
    expect((await call("GET", "/onboarding", "badcnpj")).status).toBe(404);
    expect(clicksign.envelopes.size).toBe(before);
  });

  test("a webhook signed with another secret is refused and changes nothing", async () => {
    const res = await start("forged");
    const forged = await webhook("auto_close", res.body.envelopeId, "not-the-secret");
    expect(forged.status).toBe(401);
    expect((await call("GET", "/onboarding", "forged")).body).toMatchObject({ status: "sent", accountStatus: "pending" });
  }, 20_000);

  test("a refusal declines it and never activates the account", async () => {
    const res = await start("refuses");
    expect((await webhook("refusal", res.body.envelopeId)).status).toBe(200);
    expect((await call("GET", "/onboarding", "refuses")).body).toMatchObject({ status: "declined", accountStatus: "pending" });
  }, 20_000);

  test("Clicksign refusing the token fails the send for good and frees the account to try again", async () => {
    clicksign.script({ method: "POST", path: "/api/v3/envelopes", status: 401, body: { errors: [{ status: "401", detail: "Access Token inválido" }] } });
    expect((await start("retry")).status).toBe(502);
    expect((await call("GET", "/onboarding", "retry")).status).toBe(404);
    expect((await start("retry")).status).toBe(201);
    expect((await call("GET", "/onboarding", "retry")).body.status).toBe("sent");
  }, 20_000);

  test("while Clicksign is down the send is retried until it goes through, once", async () => {
    clicksign.script({ method: "POST", path: "/api/v3/envelopes", status: 503, times: 2 });
    const res = await start("outage");
    expect([202, 503]).toContain(res.status);
    const sent = await eventually(async () => {
      const { body } = await call("GET", "/onboarding", "outage");
      return body.status === "sent" && body;
    }, 30_000);
    expect(envelopesNamed("Acme outage").map((e) => e.id)).toEqual([sent.envelopeId]);
    expect(clicksign.requestsTo("/api/v3/envelopes", "POST").length).toBeGreaterThanOrEqual(3);
  }, 40_000);
});

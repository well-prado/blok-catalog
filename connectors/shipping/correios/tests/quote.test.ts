// correios/quote@1 against the fake Correios CWS API.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CONTRACT, DR, FAKE_CARD, FAKE_CODE, FAKE_USER, startFakeCorreios } from "../fake/server";
import contract from "../nodes/v1/correios/quote/quote.contract.json";
import execute from "../nodes/v1/correios/quote/quote";
import { brlToCents } from "../nodes/v1/correios/lib/client";
import { failure, fits } from "./contract";
import { conn, ctx } from "./helpers";

const fake = startFakeCorreios();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const object = { from: { postalCode: "01001-000" }, to: { postalCode: "20040-020" }, weightGrams: 300, heightCm: 4, widthCm: 12, lengthCm: 17 };
const fails = (p: Promise<unknown>) => failure(p, contract, FAKE_CODE, btoa(`${FAKE_USER}:${FAKE_CODE}`), "fake-correios-jwt");

test("makes a token from the posting card, then price and time per service, joined, in cents", async () => {
  const f = startFakeCorreios(); // a fresh base URL: no kept token
  try {
    const out = await execute(object, ctx(f.url));
    expect(out).toEqual({
      quotes: [
        { serviceId: "03220", carrier: "Correios", service: "SEDEX", priceCents: 2560, currency: "BRL", deliveryDays: 1 },
        { serviceId: "03298", carrier: "Correios", service: "PAC", priceCents: 101990, currency: "BRL", deliveryDays: 6 },
      ],
    });
    fits(out, contract.output);
    const auth = f.requestsTo("/token/v1/autentica/cartaopostagem", "POST");
    expect(auth).toHaveLength(1);
    expect(auth[0]!.headers.get("authorization")).toBe(`Basic ${btoa(`${FAKE_USER}:${FAKE_CODE}`)}`);
    expect(auth[0]!.body).toEqual({ numero: FAKE_CARD });
    const price = f.requestsTo("/preco/v1/nacional/03220", "GET")[0]!;
    expect(price.headers.get("authorization")).toBe("Bearer fake-correios-jwt-1");
    expect(Object.fromEntries(price.query)).toEqual({
      cepOrigem: "01001000",
      cepDestino: "20040020",
      psObjeto: "300",
      tpObjeto: "2",
      comprimento: "17",
      largura: "12",
      altura: "4",
      nuContrato: CONTRACT,
      nuDR: String(DR),
    });
    expect(Object.fromEntries(f.requestsTo("/prazo/v1/nacional/03298", "GET")[0]!.query)).toEqual({ cepOrigem: "01001000", cepDestino: "20040020" });
  } finally {
    f.stop();
  }
});

test("the token is kept: a second quote makes none", async () => {
  await execute(object, ctx(fake.url));
  fake.reset();
  await execute(object, ctx(fake.url));
  expect(fake.requestsTo("/token/v1/autentica/cartaopostagem")).toHaveLength(0);
});

test("a kept token Correios no longer takes: a new one, once, and the quote goes through", async () => {
  await execute(object, ctx(fake.url));
  fake.expireTokens();
  fake.reset();
  const out = await execute({ ...object, services: ["03220"] }, ctx(fake.url));
  expect(out.quotes[0]!.priceCents).toBe(2560);
  expect(fake.requestsTo("/token/v1/autentica/cartaopostagem")).toHaveLength(1);
});

test("a service the contract does not have: that quote carries Correios' reason, the others their price", async () => {
  const out = await execute({ ...object, services: ["03220", "04227"] }, ctx(fake.url));
  expect(out.quotes[1]).toEqual({ serviceId: "04227", carrier: "Correios", service: "Mini Envios", currency: "BRL", error: "PRC-102: Produto 04227 não disponível para o contrato." });
  fits(out, contract.output);
});

test("an envelope is tpObjeto 1", async () => {
  await execute({ ...object, objectType: "envelope", services: ["03298"] }, ctx(fake.url));
  expect(fake.requestsTo("/preco/v1/nacional/03298")[0]!.query.get("tpObjeto")).toBe("1");
});

test("money: Brazilian and plain decimals in integer cents", () => {
  expect([brlToCents("25,60"), brlToCents("1.019,90"), brlToCents("0,005"), brlToCents(25.6), brlToCents("x")]).toEqual([2560, 101990, 1, 2560, undefined]);
});

test("a connection without postingCard: a configuration error, nothing sent", async () => {
  const e: any = await execute(object, { ...ctx(fake.url), connections: conn(fake.url, { postingCard: undefined }) }).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("bad input: invalid_input before any call", async () => {
    for (const bad of [{ weightGrams: 31_000 }, { weightGrams: 0.5 }, { heightCm: 0 }, { services: ["SEDEX"] }, { to: { postalCode: "123" } }])
      expect((await fails(execute({ ...object, ...bad } as any, ctx(fake.url)))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a wrong access code: unauthorized, and the message carries no secret", async () => {
    const f = startFakeCorreios();
    try {
      const e = await fails(execute(object, { ...ctx(f.url), connections: conn(f.url, { accessCode: "wrong-access-code" }) }));
      expect(e.code).toBe("unauthorized");
      expect(e.message).toContain("GTW-006");
      expect(e.message).not.toContain("wrong-access-code");
    } finally {
      f.stop();
    }
  });

  test("403: forbidden", async () => {
    fake.script({ path: "/preco/v1/nacional/*", status: 403, body: { msgs: ["GTW-010: API não autorizada para o cartão."] } });
    expect((await fails(execute(object, ctx(fake.url)))).code).toBe("forbidden");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/prazo/v1/nacional/*", status: 429, body: { msgs: ["Limite de requisições excedido."] } });
    const e = await fails(execute(object, ctx(fake.url)));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/preco/v1/nacional/*", status: 503 });
    expect((await fails(execute(object, ctx(fake.url)))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/preco/v1/nacional/*", drop: true, times: 10 });
    expect((await fails(execute(object, ctx(fake.url)))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, nothing was sent", async () => {
    const e = await fails(execute(object, ctx("http://127.0.0.1:1")));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("nothing was sent");
  });
});

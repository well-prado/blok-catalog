// correios/track@1 against the fake Correios CWS API.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_CODE, OBJECT, startFakeCorreios } from "../fake/server";
import contract from "../nodes/v1/correios/track/track.contract.json";
import execute from "../nodes/v1/correios/track/track";
import { failure, fits } from "./contract";
import { conn, ctx } from "./helpers";

const fake = startFakeCorreios();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const fails = (p: Promise<unknown>) => failure(p, contract, FAKE_CODE, "fake-correios-jwt");

test("the object's events, newest first, delivered, with the token as Bearer", async () => {
  const out = await execute({ code: OBJECT.toLowerCase() }, ctx(fake.url));
  expect(out).toEqual({
    code: OBJECT,
    delivered: true,
    expectedDate: "2026-12-22T23:59:59",
    service: "SEDEX",
    events: [
      { code: "BDE", type: "01", description: "Objeto entregue ao destinatário", at: "2026-12-21T14:05:00", city: "RIO DE JANEIRO", state: "RJ", unit: "Unidade de Distribuição" },
      { code: "OEC", type: "01", description: "Objeto saiu para entrega ao destinatário", at: "2026-12-21T08:10:00", city: "RIO DE JANEIRO", state: "RJ", unit: "Unidade de Distribuição" },
      { code: "PO", type: "01", description: "Objeto postado", detail: "Postado depois do horário limite", at: "2026-12-20T16:30:00", city: "SAO PAULO", state: "SP", unit: "Agência dos Correios" },
    ],
  });
  fits(out, contract.output);
  const r = fake.requestsTo(`/srorastro/v1/objetos/${OBJECT}`, "GET")[0]!;
  expect(r.query.get("resultado")).toBe("T");
  expect(r.headers.get("authorization")).toMatch(/^Bearer fake-correios-jwt-\d+$/);
});

test("not delivered yet: delivered false", async () => {
  fake.script({
    path: "/srorastro/v1/objetos/*",
    body: { objetos: [{ codObjeto: OBJECT, eventos: [{ codigo: "PO", tipo: "01", dtHrCriado: "2026-12-20T16:30:00", descricao: "Objeto postado" }] }] },
  });
  const out = await execute({ code: OBJECT }, ctx(fake.url));
  expect(out).toEqual({ code: OBJECT, delivered: false, events: [{ code: "PO", type: "01", description: "Objeto postado", at: "2026-12-20T16:30:00" }] });
});

describe("errors", () => {
  test("a code that is not an object code: invalid_input before any call", async () => {
    expect((await fails(execute({ code: "123" }, ctx(fake.url)))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an object Correios does not know: not_found, in its words", async () => {
    const e = await fails(execute({ code: "BB000000000BR" }, ctx(fake.url)));
    expect(e).toMatchObject({ code: "not_found", message: "SRO-020: Objeto não encontrado na base de dados dos Correios." });
  });

  test("a wrong access code: unauthorized", async () => {
    const f = startFakeCorreios();
    try {
      expect((await fails(execute({ code: OBJECT }, { ...ctx(f.url), connections: conn(f.url, { accessCode: "nope-code" }) }))).code).toBe("unauthorized");
    } finally {
      f.stop();
    }
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/srorastro/v1/objetos/*", status: 500 });
    expect((await fails(execute({ code: OBJECT }, ctx(fake.url)))).code).toBe("upstream_unavailable");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/srorastro/v1/objetos/*", status: 429, body: { msgs: ["Limite excedido."] } });
    expect((await fails(execute({ code: OBJECT }, ctx(fake.url)))).code).toBe("rate_limited");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await fails(execute({ code: OBJECT }, ctx("http://127.0.0.1:1")))).code).toBe("upstream_unavailable");
  });
});

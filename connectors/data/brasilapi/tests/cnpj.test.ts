// brasilapi/cnpj@1 against the fake BrasilAPI.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { KNOWN_CNPJ, startFakeBrasilApi } from "../fake/server";
import contract from "../nodes/v1/brasilapi/cnpj/cnpj.contract.json";
import execute from "../nodes/v1/brasilapi/cnpj/cnpj";
import { ctxFor, failure, fitsSchema } from "./helpers";

const fake = startFakeBrasilApi();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = () => ctxFor(fake.url);

test("a punctuated CNPJ: one GET with the 14 digits, the company cut down to the stable fields", async () => {
  const out = await execute({ cnpj: "19.131.243/0001-97" }, ctx());
  expect(out).toEqual({
    cnpj: KNOWN_CNPJ,
    legalName: "OPEN KNOWLEDGE BRASIL",
    tradeName: "REDE PELO CONHECIMENTO LIVRE",
    status: "ATIVA",
    statusDate: "2013-10-03",
    openedAt: "2013-10-03",
    legalNature: "Associação Privada",
    size: "DEMAIS",
    shareCapital: 0,
    mainActivity: { code: "9430800", description: "Atividades de associações de defesa de direitos sociais" },
    secondaryActivities: [{ code: "9493600", description: "Atividades de organizações associativas ligadas à cultura e à arte" }],
    address: {
      street: "ALAMEDA FRANCA",
      number: "144",
      complement: "APT   34",
      neighborhood: "JARDIM PAULISTA",
      city: "SAO PAULO",
      state: "SP",
      cep: "01422000",
      ibgeCode: "3550308",
    },
    partners: [{ name: "NATALIA MAZOTTE CORTEZ", role: "Presidente", since: "2019-02-14" }],
  });
  fitsSchema(out, contract.output);
  expect(JSON.stringify(out)).not.toContain("***059967**"); // no partner documents
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "GET", path: `/api/cnpj/v1/${KNOWN_CNPJ}` });
});

test("missing optional fields answer null and empty lists, never undefined", async () => {
  fake.script({ path: "/api/cnpj/v1/*", body: { cnpj: KNOWN_CNPJ, razao_social: "X LTDA", nome_fantasia: "", cnae_fiscal: null } });
  const out = await execute({ cnpj: KNOWN_CNPJ }, ctx());
  expect(out).toMatchObject({ legalName: "X LTDA", tradeName: null, mainActivity: null, secondaryActivities: [], partners: [] });
  expect(out.address).toEqual({ street: null, number: null, complement: null, neighborhood: null, city: null, state: null, cep: null, ibgeCode: null });
  fitsSchema(out, contract.output);
});

describe("errors", () => {
  test("a wrong check digit, a short or a repeated CNPJ: invalid_input, nothing sent", async () => {
    for (const cnpj of ["19.131.243/0001-98", "1913124300019", "00000000000000", "19131243000197x"])
      expect((await failure(execute({ cnpj }, ctx()), contract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("the alphanumeric CNPJ (July 2026) passes the local check", async () => {
    const e = await failure(execute({ cnpj: "12.abc.345/01de-35" }, ctx()), contract);
    expect(e.code).toBe("not_found");
    expect(fake.requests[0]!.path).toBe("/api/cnpj/v1/12ABC34501DE35");
  });

  test("an unknown CNPJ: not_found, in BrasilAPI's words", async () => {
    const e = await failure(execute({ cnpj: "00.000.000/0001-91" }, ctx()), contract);
    expect(e).toMatchObject({ code: "not_found", message: "CNPJ 00000000000191 não encontrado." });
  });

  test("429: rate_limited, in BrasilAPI's words", async () => {
    fake.script({ path: "/api/cnpj/v1/*", status: 429, body: { message: "Limite de requisições atingido" } });
    const e = await failure(execute({ cnpj: KNOWN_CNPJ }, ctx()), contract);
    expect(e).toMatchObject({ code: "rate_limited", message: "Limite de requisições atingido" });
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/api/cnpj/v1/*", status: 502, body: { message: "Bad gateway" } });
    expect(await failure(execute({ cnpj: KNOWN_CNPJ }, ctx()), contract)).toMatchObject({ code: "upstream_unavailable", message: "Bad gateway" });
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ cnpj: KNOWN_CNPJ }, ctxFor("http://127.0.0.1:9")), contract)).code).toBe("upstream_unavailable");
  });
});

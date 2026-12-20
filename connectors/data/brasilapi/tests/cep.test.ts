// brasilapi/cep@1 against the fake BrasilAPI.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CITY_CEP, KNOWN_CEP, startFakeBrasilApi } from "../fake/server";
import contract from "../nodes/v1/brasilapi/cep/cep.contract.json";
import execute from "../nodes/v1/brasilapi/cep/cep";
import { ctxFor, failure, fitsSchema } from "./helpers";

const fake = startFakeBrasilApi();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = () => ctxFor(fake.url);

test("a CEP with a hyphen: one GET of v2, the address with numeric coordinates", async () => {
  const out = await execute({ cep: "01001-000" }, ctx());
  expect(out).toEqual({
    cep: KNOWN_CEP,
    state: "SP",
    city: "São Paulo",
    neighborhood: "Sé",
    street: "Praça da Sé",
    service: "open-cep",
    location: { latitude: -23.5507, longitude: -46.6339 },
  });
  fitsSchema(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "GET", path: `/api/cep/v2/${KNOWN_CEP}` });
});

test("a whole-city CEP: street and neighborhood null, no coordinates", async () => {
  const out = await execute({ cep: CITY_CEP }, ctx());
  expect(out).toMatchObject({ cep: CITY_CEP, city: "Poconé", street: null, neighborhood: null, location: null });
  fitsSchema(out, contract.output);
});

test("without a brasilapi connection it calls the real BrasilAPI (no connection required)", async () => {
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return Response.json({ cep: KNOWN_CEP, state: "SP", city: "São Paulo", location: {} });
  }) as any;
  try {
    expect(await execute({ cep: KNOWN_CEP }, {})).toMatchObject({ cep: KNOWN_CEP, location: null });
  } finally {
    globalThis.fetch = real;
  }
  expect(calls).toEqual([`https://brasilapi.com.br/api/cep/v2/${KNOWN_CEP}`]);
});

describe("errors", () => {
  test("a malformed CEP: invalid_input, nothing sent", async () => {
    for (const cep of ["0100100", "010010000", "01001-0000", "abcde-fgh", ""])
      expect((await failure(execute({ cep }, ctx()), contract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("an unknown CEP: not_found, in BrasilAPI's words", async () => {
    const e = await failure(execute({ cep: "99999-999" }, ctx()), contract);
    expect(e).toMatchObject({ code: "not_found", message: "Todos os serviços de CEP retornaram erro." });
  });

  test("400 from BrasilAPI: invalid_input", async () => {
    fake.script({ path: "/api/cep/v2/*", status: 400, body: { message: "CEP inválido", type: "validation_error" } });
    expect(await failure(execute({ cep: KNOWN_CEP }, ctx()), contract)).toMatchObject({ code: "invalid_input", message: "CEP inválido" });
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/api/cep/v2/*", status: 429, body: { message: "Too many requests" } });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()), contract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/api/cep/v2/*", status: 503 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("a 200 that is not JSON: upstream_unavailable", async () => {
    fake.script({ path: "/api/cep/v2/*", status: 200 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/api/cep/v2/*", drop: true, times: 2 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ cep: KNOWN_CEP }, ctxFor("http://127.0.0.1:9")), contract)).code).toBe("upstream_unavailable");
  });
});

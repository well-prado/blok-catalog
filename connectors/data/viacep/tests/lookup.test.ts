// viacep/lookup@1 against the fake ViaCEP.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { CITY_CEP, KNOWN_CEP, startFakeViaCep } from "../fake/server";
import contract from "../nodes/v1/viacep/lookup/lookup.contract.json";
import execute from "../nodes/v1/viacep/lookup/lookup";

const fake = startFakeViaCep();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const ctxFor = (apiBase: string) => ({ runId: "run_1", stepKey: "run_1:cep", attempt: 1, stepStarts: 1, connections: { viacep: { apiBase } } });
const ctx = () => ctxFor(fake.url);

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  return e as Error & { code: string };
}

function fitsContract(out: object) {
  const { properties, required } = contract.output;
  expect(Object.keys(out).sort()).toEqual(Object.keys(properties).sort());
  for (const k of required) expect(out).toHaveProperty(k);
}

test("a CEP with a hyphen: one GET of /ws/{cep}/json/, the address in English keys", async () => {
  const out = await execute({ cep: "01001-000" }, ctx());
  expect(out).toEqual({
    cep: KNOWN_CEP,
    street: "Praça da Sé",
    complement: "lado ímpar",
    neighborhood: "Sé",
    city: "São Paulo",
    state: "SP",
    stateName: "São Paulo",
    region: "Sudeste",
    ibgeCode: "3550308",
    ddd: "11",
  });
  fitsContract(out);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "GET", path: `/ws/${KNOWN_CEP}/json/` });
});

test("a whole-city CEP: empty strings answer null", async () => {
  const out = await execute({ cep: CITY_CEP }, ctx());
  expect(out).toMatchObject({ cep: CITY_CEP, city: "Poconé", state: "MT", street: null, neighborhood: null, complement: null });
  fitsContract(out);
});

test("an older answer without estado and regiao: null, not missing", async () => {
  fake.script({ path: "/ws/*/json/", body: { cep: "01001-000", logradouro: "Praça da Sé", localidade: "São Paulo", uf: "SP" } });
  const out = await execute({ cep: KNOWN_CEP }, ctx());
  expect(out).toMatchObject({ stateName: null, region: null, ibgeCode: null, ddd: null });
  fitsContract(out);
});

test("without a viacep connection it calls the real ViaCEP (no connection required)", async () => {
  const calls: string[] = [];
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    return Response.json({ cep: "01001-000", localidade: "São Paulo", uf: "SP" });
  }) as any;
  try {
    expect(await execute({ cep: KNOWN_CEP }, {})).toMatchObject({ cep: KNOWN_CEP, city: "São Paulo" });
  } finally {
    globalThis.fetch = real;
  }
  expect(calls).toEqual([`https://viacep.com.br/ws/${KNOWN_CEP}/json/`]);
});

describe("errors", () => {
  test("a malformed CEP: invalid_input, nothing sent", async () => {
    for (const cep of ["0100100", "010010000", "01-001-000", "abcdefgh", ""])
      expect((await failure(execute({ cep }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test('an unknown CEP ({"erro": "true"}): not_found', async () => {
    expect((await failure(execute({ cep: "99999-999" }, ctx()))).code).toBe("not_found");
  });

  test('{"erro": true} as a boolean: not_found too', async () => {
    fake.script({ path: "/ws/*/json/", body: { erro: true } });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()))).code).toBe("not_found");
  });

  test("ViaCEP's HTML 400: invalid_input", async () => {
    fake.script({ path: "/ws/*/json/", status: 400 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()))).code).toBe("invalid_input");
  });

  test("404: not_found", async () => {
    fake.script({ path: "/ws/*/json/", status: 404 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()))).code).toBe("not_found");
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/ws/*/json/", status: 429 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()))).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/ws/*/json/", status: 503 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a 200 that is not JSON: upstream_unavailable", async () => {
    fake.script({ path: "/ws/*/json/", status: 200 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/ws/*/json/", drop: true, times: 2 });
    expect((await failure(execute({ cep: KNOWN_CEP }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ cep: KNOWN_CEP }, ctxFor("http://127.0.0.1:9")))).code).toBe("upstream_unavailable");
  });
});

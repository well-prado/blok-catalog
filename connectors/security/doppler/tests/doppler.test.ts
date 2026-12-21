// The doppler nodes against the fake Doppler API: one test per behaviour the contracts promise.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { TOKEN, startFakeDoppler } from "../fake/server";
import getContract from "../nodes/v1/doppler/get-secret/get-secret.contract.json";
import downloadContract from "../nodes/v1/doppler/download/download.contract.json";
import getSecret from "../nodes/v1/doppler/get-secret/get-secret";
import download from "../nodes/v1/doppler/download/download";

const fake = startFakeDoppler();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ doppler: { token: TOKEN, apiBase: fake.url, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:secret", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(TOKEN);
  expect(String(e.message)).not.toContain("sk_test_fake_123");
  return e as Error & { code: string };
}

function fitsContract(schema: any, out: any) {
  for (const k of Object.keys(out)) expect(Object.keys(schema.properties)).toContain(k);
  for (const k of schema.required) expect(out).toHaveProperty(k);
}

test("both read only; rate_limited, upstream_unavailable and timeout are retryable", () => {
  for (const c of [getContract, downloadContract]) {
    expect(c.effects).toEqual([]);
    expect(c.retryable).toEqual(["rate_limited", "upstream_unavailable", "timeout"]);
  }
});

describe("doppler/get-secret@1", () => {
  test("GET /v3/configs/config/secret?name= with the bearer token: the computed value", async () => {
    const out = await getSecret({ name: "API_URL" }, ctx());
    expect(out).toEqual({ name: "API_URL", value: "https://api.example.com/v1" });
    fitsContract(getContract.output, out);
    const req = fake.requests[0]!;
    expect(req).toMatchObject({ method: "GET", path: "/v3/configs/config/secret" });
    expect(Object.fromEntries(req.query)).toEqual({ name: "API_URL" });
    expect(req.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
  });

  test("project and config go together on the query", async () => {
    await getSecret({ name: "STRIPE_KEY", project: "backend", config: "prd" }, ctx());
    expect(Object.fromEntries(fake.requests[0]!.query)).toEqual({ name: "STRIPE_KEY", project: "backend", config: "prd" });
    expect((await failure(getContract, getSecret({ name: "X", config: "prd" }, ctx()))).code).toBe("invalid_input");
  });

  test("an unknown secret or config: not_found in Doppler's words", async () => {
    expect(await failure(getContract, getSecret({ name: "NOPE" }, ctx()))).toMatchObject({ code: "not_found", message: "Could not find requested secret" });
    expect((await failure(getContract, getSecret({ name: "API_URL", project: "other", config: "dev" }, ctx()))).code).toBe("not_found");
  });

  test("a name that is not a secret name: invalid_input, nothing sent", async () => {
    expect((await failure(getContract, getSecret({ name: "A-B" }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("doppler/download@1", () => {
  test("every secret, computed, without Doppler's own variables", async () => {
    const out = await download({}, ctx());
    expect(out).toEqual({
      secrets: { API_HOST: "api.example.com", API_URL: "https://api.example.com/v1", STRIPE_KEY: "sk_test_fake_123", TENANT_42_API_KEY: "tenant42-key-abcd" },
      count: 4,
    });
    fitsContract(downloadContract.output, out);
    expect(fake.requests[0]).toMatchObject({ method: "GET", path: "/v3/configs/config/secrets/download" });
    expect(fake.requests[0]!.query.get("format")).toBe("json");
  });

  test("includeDopplerVars keeps DOPPLER_PROJECT, DOPPLER_CONFIG and DOPPLER_ENVIRONMENT", async () => {
    const out = await download({ includeDopplerVars: true }, ctx());
    expect(out.count).toBe(7);
    expect(out.secrets.DOPPLER_PROJECT).toBe("backend");
  });

  test("names: only those, and the ones the config lacks in missing", async () => {
    expect(await download({ names: ["API_HOST", "NOPE"] }, ctx())).toEqual({ secrets: { API_HOST: "api.example.com" }, count: 1, missing: ["NOPE"] });
    expect(await download({ names: ["API_HOST"] }, ctx())).toEqual({ secrets: { API_HOST: "api.example.com" }, count: 1 });
  });

  test("a bad name in names: invalid_input, nothing sent", async () => {
    expect((await failure(downloadContract, download({ names: ["A B"] }, ctx()))).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });
});

describe("errors, for every node", () => {
  const calls = [
    ["get-secret", getContract, "/v3/configs/config/secret", (c: any) => getSecret({ name: "STRIPE_KEY" }, c)],
    ["download", downloadContract, "/v3/configs/config/secrets/download", (c: any) => download({}, c)],
  ] as const;
  for (const [name, contract, path, call] of calls) {
    describe(name, () => {
      test("no token: unauthorized, nothing sent", async () => {
        expect((await failure(contract, call(ctx({ connections: conn({ token: undefined }) })))).code).toBe("unauthorized");
        expect(fake.requests).toHaveLength(0);
      });
      test("a wrong token (401): unauthorized, without the token", async () => {
        const e = await failure(contract, call(ctx({ connections: conn({ token: "dp.st.wrong.123" }) })));
        expect(e).toMatchObject({ code: "unauthorized", message: "Invalid Auth token" });
      });
      for (const [status, code] of [[400, "invalid_input"], [403, "forbidden"], [429, "rate_limited"], [500, "upstream_unavailable"]] as const)
        test(`${status}: ${code}`, async () => {
          fake.script({ path, status, body: { messages: ["said"], success: false } });
          expect((await failure(contract, call(ctx()))).code).toBe(code);
        });
      test("a dropped connection: upstream_unavailable", async () => {
        fake.script({ path, drop: true, times: 2 });
        expect((await failure(contract, call(ctx()))).code).toBe("upstream_unavailable");
      });
      test("no answer in time: timeout", async () => {
        const real = globalThis.fetch;
        globalThis.fetch = (async () => {
          throw new DOMException("The operation timed out.", "TimeoutError");
        }) as any;
        try {
          expect((await failure(contract, call(ctx()))).code).toBe("timeout");
        } finally {
          globalThis.fetch = real;
        }
      });
    });
  }
});

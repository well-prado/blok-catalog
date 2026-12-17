// What every test of this connector shares: a fake per test file, a step context bound to it, and the contract checks.
import { afterAll, beforeEach, expect } from "bun:test";
import { API_VERSION, FAKE_PHONE_NUMBER_ID, FAKE_TOKEN, startFakeWhatsApp } from "../fake/server";

export function useFake() {
  const fake = startFakeWhatsApp();
  afterAll(() => fake.stop());
  beforeEach(() => fake.reset());
  const ctx = (over: Record<string, unknown> = {}) => ({
    runId: "run_1",
    stepKey: "run_1:send",
    attempt: 1,
    stepStarts: 1,
    connections: { whatsapp: { accessToken: FAKE_TOKEN, phoneNumberId: FAKE_PHONE_NUMBER_ID, apiBase: `${fake.url}/${API_VERSION}` } },
    ...over,
  });
  return { fake, ctx };
}

// The thrown error, checked for a declared code and for never carrying the token.
export async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_TOKEN);
  return e as Error & { code: string };
}

export function fitsContract(out: object, contract: { output: { properties: object; required: string[] } }) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

// Shared by the posthog tests: each file's own fake, the step's ctx, and the checks every error and output goes through.
import { afterAll, beforeEach, expect } from "bun:test";
import { FAKE_KEY, startFakePosthog } from "../fake/server";

// A fake for the calling test file, stopped after it and reset before each of its tests.
export function useFake() {
  const fake = startFakePosthog();
  afterAll(() => fake.stop());
  beforeEach(() => fake.reset());
  return fake;
}

export const ctx = (fake: { url: string }, over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:track",
  attempt: 1,
  stepStarts: 1,
  connections: { posthog: { apiKey: FAKE_KEY, apiBase: fake.url } },
  ...over,
});

export async function failure(contract: { errors: string[] }, p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

export function fitsContract(contract: { output: { properties: object; required: string[] } }, out: object) {
  for (const k of Object.keys(out)) expect(Object.keys(contract.output.properties)).toContain(k);
  for (const k of contract.output.required) expect(out).toHaveProperty(k);
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

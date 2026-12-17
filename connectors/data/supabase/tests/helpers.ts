// The checks every supabase node's tests share: a run context bound to the fake, a declared error that never
// carries the key, and an output that fits its contract.
import { expect } from "bun:test";
import { FAKE_KEY } from "../fake/server";

export const ctxFor =
  (url: string) =>
  (over: Record<string, unknown> = {}) => ({
    runId: "run_1",
    stepKey: "run_1:write",
    attempt: 1,
    stepStarts: 1,
    connections: { supabase: { url, serviceKey: FAKE_KEY } },
    ...over,
  });

export async function failure(p: Promise<unknown>, errors: string[], secret = FAKE_KEY) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(errors).toContain(e.code);
  expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

export function fitsContract(out: object, output: { properties: object; required: string[] }) {
  for (const k of Object.keys(out)) expect(Object.keys(output.properties)).toContain(k);
  for (const k of output.required) expect(out).toHaveProperty(k);
}

// The checks every firebase node's tests share: a run context bound to the fake, a declared error that never
// carries the access token, and an output that fits its contract.
import { expect } from "bun:test";
import { FAKE_PROJECT, FAKE_TOKEN } from "../fake/server";

export const ctxFor =
  (apiBase: string) =>
  (over: Record<string, unknown> = {}) => ({
    runId: "run_1",
    stepKey: "run_1:write",
    attempt: 1,
    stepStarts: 1,
    connections: { firebase: { projectId: FAKE_PROJECT, accessToken: FAKE_TOKEN, apiBase } },
    ...over,
  });

export async function failure(p: Promise<unknown>, errors: string[], secret = FAKE_TOKEN) {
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

// What the oidc tests share: a context bound to an issuer of the fake, and a failure that must be a declared code.
import { expect } from "bun:test";
import { CLIENT_ID, CLIENT_SECRET } from "../fake/server";

export const ctx = (oidc: Record<string, unknown>) => ({
  runId: "run_1",
  stepKey: "run_1:login",
  attempt: 1,
  stepStarts: 1,
  connections: { oidc: { clientId: CLIENT_ID, clientSecret: CLIENT_SECRET, ...oidc } },
});

export async function failure(p: Promise<unknown>, errors: string[]) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(errors).toContain(e.code);
  expect(String(e.message)).not.toContain(CLIENT_SECRET);
  return e as Error & { code: string };
}

export function fitsContract(out: object, output: any) {
  for (const k of Object.keys(out)) expect(Object.keys(output.properties)).toContain(k);
  for (const k of output.required) expect(out).toHaveProperty(k);
}

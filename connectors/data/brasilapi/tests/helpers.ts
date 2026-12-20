// What every brasilapi test shares: the fake, a ctx pointing at it, and checks against a node's contract.
import { expect } from "bun:test";

export const ctxFor = (apiBase: string, over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:lookup",
  attempt: 1,
  stepStarts: 1,
  connections: { brasilapi: { apiBase } },
  ...over,
});

export async function failure(p: Promise<unknown>, contract: { errors: string[] }) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  return e as Error & { code: string };
}

// Every key the output has is in the contract, and every required one is there (nested objects too).
export function fitsSchema(value: any, schema: any) {
  if (value === null) return expect([schema.type].flat()).toContain("null");
  if (Array.isArray(value)) return value.forEach((v) => fitsSchema(v, schema.items));
  if (typeof value !== "object") return;
  const props = schema.properties ?? {};
  for (const k of Object.keys(value)) expect(Object.keys(props)).toContain(k);
  for (const k of schema.required ?? []) expect(value).toHaveProperty(k);
  for (const [k, v] of Object.entries(value)) fitsSchema(v, props[k]);
}

// Test helpers: an output that fits its closed contract, and a failure with a declared code that never carries a secret.
import { expect } from "bun:test";

export function fits(value: any, schema: any) {
  if (schema?.properties && value && typeof value === "object") {
    for (const k of Object.keys(value)) expect(Object.keys(schema.properties)).toContain(k);
    for (const k of schema.required ?? []) expect(value).toHaveProperty(k);
    for (const [k, v] of Object.entries(value)) fits(v, schema.properties[k]);
  }
  if (schema?.items && Array.isArray(value)) for (const v of value) fits(v, schema.items);
}

export async function failure(p: Promise<unknown>, contract: { errors: string[] }, ...secrets: string[]) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const s of secrets) expect(String(e.message)).not.toContain(s);
  return e as Error & { code: string };
}

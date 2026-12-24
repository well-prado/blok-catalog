// Test helpers: an output that fits its closed contract, and a failure with a declared code that never carries a secret.
import { expect } from "bun:test";

const kind = (v: unknown) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);

export function fits(value: any, schema: any) {
  if (value === undefined || !schema) return;
  const types: string[] = [schema.type ?? []].flat();
  if (types.length) expect(types.includes("number") && kind(value) === "integer" ? "number" : kind(value)).toBeOneOf(types);
  if (schema.enum) expect(schema.enum).toContain(value);
  if (schema?.properties && value && typeof value === "object") {
    for (const k of Object.keys(value)) if (value[k] !== undefined) expect(Object.keys(schema.properties)).toContain(k);
    for (const k of schema.required ?? []) expect(value).toHaveProperty(k);
    for (const [k, v] of Object.entries(value)) fits(v, schema.properties[k]);
  }
  if (schema?.items && Array.isArray(value)) for (const v of value) fits(v, schema.items);
}

export async function failure(p: Promise<unknown>, contract: { errors: string[] }, conn: Record<string, string>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  for (const secret of Object.values(conn)) if (secret.startsWith("fake-")) expect(String(e.message)).not.toContain(secret);
  return e as Error & { code: string };
}

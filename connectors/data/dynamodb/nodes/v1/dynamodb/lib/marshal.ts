// Plain JSON to DynamoDB's typed values ({S: "x"}, {N: "1"}, ...) and back.
export type Typed = Record<string, any>;

export function toTyped(v: unknown): Typed {
  if (v === null || v === undefined) return { NULL: true };
  if (typeof v === "string") return { S: v };
  if (typeof v === "number") return { N: String(v) };
  if (typeof v === "boolean") return { BOOL: v };
  if (Array.isArray(v)) return { L: v.map(toTyped) };
  return { M: itemOf(v as Record<string, unknown>) };
}

export const itemOf = (o: Record<string, unknown>): Typed =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined).map(([k, v]) => [k, toTyped(v)]));

export function toPlain(t: Typed): unknown {
  const [[type, v]] = Object.entries(t) as [[string, any]];
  if (type === "N") return Number(v);
  if (type === "NS") return v.map(Number);
  if (type === "NULL") return null;
  if (type === "L") return v.map(toPlain);
  if (type === "M") return plainOf(v);
  return v; // S, BOOL, B, SS, BS
}

export const plainOf = (item: Typed): Record<string, unknown> => Object.fromEntries(Object.entries(item).map(([k, v]) => [k, toPlain(v)]));

// weaviate/query@1: The score is 1 minus Weaviate's distance: with cosine, 1 is the same direction.
import { call, fail, type Ctx, KEY, named } from "../lib/client.ts";

type Input = {
  collection: string;
  vector: number[];
  topK: number;
  filter?: Record<string, unknown>;
  fields?: string[];
  tenant?: string;
};
type Output = { matches: { id: string; score: number; metadata: unknown }[] };

const kind = (v: unknown) => {
  if (typeof v === "string") return "valueText";
  if (typeof v === "boolean") return "valueBoolean";
  if (typeof v === "number") return Number.isInteger(v) ? "valueInt" : "valueNumber";
  throw fail("invalid_input", "a filter value is a text, a number or a boolean");
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const equal = Object.entries(input.filter ?? {}).map(([k, v]) => `{path: ["${named(k)}"], operator: Equal, ${kind(v)}: ${JSON.stringify(v)}}`);
  const where = equal.length > 1 ? `{operator: And, operands: [${equal.join(", ")}]}` : equal[0];
  const args = [
    `limit: ${input.topK}`, `nearVector: {vector: ${JSON.stringify(input.vector)}}`,
    ...(where ? [`where: ${where}`] : []), ...(input.tenant ? [`tenant: ${JSON.stringify(input.tenant)}`] : []),
  ].join(", ");
  const fields = [...new Set([KEY, ...(input.fields ?? []).map(named)])].join(" ");
  const { data } = await call(ctx, "POST", "/v1/graphql", { json: { query: `{ Get { ${named(input.collection)}(${args}) { ${fields} _additional { id distance } } } }` } });
  return {
    matches: data.data.Get[input.collection].map(({ _additional, [KEY]: key, ...metadata }: any) => ({ id: key ?? _additional.id, score: 1 - _additional.distance, metadata })),
  };
}

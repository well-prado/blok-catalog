// crunchbase/get@1: Reads one company, person or round, with the relations asked for.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  kind: "organizations" | "people" | "funding_rounds" | "acquisitions" | "investments" | "events" | "ipos" | "funds" | "jobs" | "locations" | "categories";
  id: string;
  fields: string[];
  cards?: string[];
};
type Output = { uuid: string | null; fields: unknown; cards: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/entities/${input.kind}/${encodeURIComponent(input.id)}`, { query: { field_ids: input.fields.join(","), card_ids: input.cards?.join(",") } });
  return { uuid: data.properties?.identifier?.uuid ?? null, fields: data.properties ?? {}, cards: data.cards ?? {} };
}

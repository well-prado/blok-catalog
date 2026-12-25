// crunchbase/find-id@1: Finds companies, people, places or categories by the start of their name.
import { call, type Ctx } from "../lib/client.ts";

type Input = { text: string; kinds?: string[]; limit?: number };
type Output = {
  matches: { uuid: string; name: string; permalink: string | null; kind: string; description: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/autocompletes", { query: { query: input.text, collection_ids: input.kinds?.join(","), limit: input.limit } });
  return {
    matches: data.entities.map((x: any) => ({
      uuid: x.identifier.uuid, name: x.identifier.value ?? "", permalink: x.identifier.permalink ?? null, kind: x.identifier.entity_def_id, description: x.short_description ?? null,
    })),
  };
}

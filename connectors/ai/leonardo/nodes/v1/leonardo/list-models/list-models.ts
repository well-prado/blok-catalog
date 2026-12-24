// leonardo/list-models@1: Lists the models the API takes, with the JSON Schema of each one's parameters.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { models: { id: string; name: string; parameters: unknown }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/models");
  return { models: (data.productionApiAvailableModels ?? []).map((m: any) => ({ id: m.id, name: m.name ?? "", parameters: m.parameters ?? null })) };
}

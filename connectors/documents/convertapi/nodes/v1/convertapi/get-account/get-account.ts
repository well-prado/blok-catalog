// convertapi/get-account@1: Reads how many conversions the plan has and how many are used.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { active: boolean; total: number; used: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/user");
  return { active: data.Active, total: data.ConversionsTotal, used: data.ConversionsConsumed };
}

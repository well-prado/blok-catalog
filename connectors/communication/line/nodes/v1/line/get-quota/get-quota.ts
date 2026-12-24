// line/get-quota@1: Tells how many messages the account may send this month, and how many it has sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {  };
type Output = { limit: number | null; used: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/bot/message/quota");
  const used = await call(ctx, "GET", "/v2/bot/message/quota/consumption");
  return { limit: data.type === "limited" ? data.value : null, used: used.data.totalUsage };
}

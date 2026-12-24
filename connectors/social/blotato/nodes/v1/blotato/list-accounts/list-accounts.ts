// blotato/list-accounts@1: Lists the connected social accounts, whose ids publish-post takes.
import { call, type Ctx } from "../lib/client.ts";

type Input = { platform?: string };
type Output = { accounts: { accountId: string; platform: string; username: string; name: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/users/me/accounts", { query: { platform: input.platform } });
  return { accounts: (data.items ?? []).map((x: any) => ({ accountId: String(x.id), platform: x.platform, username: x.username ?? "", name: x.fullname ?? "" })) };
}

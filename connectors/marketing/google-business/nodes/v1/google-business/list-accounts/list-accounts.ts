// google-business/list-accounts@1: Lists the accounts the token manages.
import { call, type Ctx } from "../lib/client.ts";

type Input = { cursor?: string };
type Output = { accounts: { id: string; name: string; type: string }[]; cursor: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/accounts", { query: { pageToken: input.cursor } });
  return { accounts: (data.accounts ?? []).map((x: any) => ({ id: x.name, name: x.accountName ?? "", type: x.type ?? "" })), cursor: data.nextPageToken ?? null };
}

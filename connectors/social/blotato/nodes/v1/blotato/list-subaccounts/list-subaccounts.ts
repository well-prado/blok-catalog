// blotato/list-subaccounts@1: Lists the pages, playlists or channels of an account: a Facebook page's id goes in
// publish-post's target.
import { call, type Ctx } from "../lib/client.ts";

type Input = { accountId: string };
type Output = { subaccounts: { id: string; name: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/users/me/accounts/${encodeURIComponent(input.accountId)}/subaccounts`);
  return { subaccounts: (data.items ?? []).map((x: any) => ({ id: String(x.id), name: x.name ?? "" })) };
}

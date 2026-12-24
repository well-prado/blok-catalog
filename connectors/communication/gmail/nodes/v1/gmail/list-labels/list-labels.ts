// gmail/list-labels@1: Lists the account's labels and their ids.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = {  };
type Output = { labels: { id: string; name: string; type: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const got = await gmail(ctx, "GET", "/gmail/v1/users/me/labels");
  return { labels: (got.labels ?? []).map((l: any) => ({ id: l.id, name: l.name, type: l.type ?? "user" })) };
}
